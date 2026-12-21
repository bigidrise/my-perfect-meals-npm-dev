import { useCallback, useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { Users, Mail, UserPlus2, ExternalLink, Wifi, WifiOff } from "lucide-react";
import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GlassCard, GlassCardContent } from "@/components/glass/GlassCard";
import { PillButton } from "@/components/ui/pill-button";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { ProfessionalIntroOverlay } from "@/components/pro/ProfessionalIntroOverlay";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";
import { ProRole } from "@/lib/proData";
import { fetchWorkspaceAvailability } from "@/lib/workspaceAvailability";

type Permissions = {
  canViewMacros: boolean;
  canAddMeals: boolean;
  canEditPlan: boolean;
};

type CareMember = {
  id: string;
  name: string;
  email?: string;
  role: ProRole;
  status: "pending" | "active" | "revoked";
  permissions: Permissions;
};

const DEFAULT_PERMS: Record<ProRole, Permissions> = {
  trainer: { canViewMacros: true, canAddMeals: true, canEditPlan: true },
  doctor: { canViewMacros: true, canAddMeals: false, canEditPlan: false },
  dietitian: { canViewMacros: true, canAddMeals: true, canEditPlan: true },
  nutritionist: { canViewMacros: true, canAddMeals: true, canEditPlan: true },
  pa: { canViewMacros: true, canAddMeals: false, canEditPlan: false },
  np: { canViewMacros: true, canAddMeals: false, canEditPlan: false },
  rn: { canViewMacros: true, canAddMeals: false, canEditPlan: false },
};

export interface StudioCareTeamProps {
  workspace?: "trainer" | "clinician";
  syntheticContent?: ReactNode;
}

export default function StudioCareTeam({
  workspace = "trainer",
  syntheticContent,
}: StudioCareTeamProps = {}) {
  const isClinician = workspace === "clinician";
  const synthetic = syntheticContent !== undefined;
  const ns = isClinician ? "physicianCareTeam" : "trainerCareTeam";
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const { user } = useAuth();

  useEffect(() => {
    if (!user || synthetic) return;
    if (isClinician) {
      const isAdmin = user.role === "admin";
      const isPhysician = user.professionalRole === "physician";
      if (!isAdmin && !isPhysician) {
        setLocation("/more");
      }
      return;
    }

    let active = true;
    fetchWorkspaceAvailability()
      .then((availability) => {
        if (
          active &&
          (!availability.studio.available ||
            availability.studio.readiness !== "ready")
        ) {
          setLocation("/more");
        }
      })
      .catch(() => {
        if (active) setLocation("/more");
      });
    return () => {
      active = false;
    };
  }, [user, user?.id, isClinician, setLocation, synthetic]);

  const defaultRole: ProRole = isClinician ? "doctor" : "trainer";
  const [, setMembers] = useState<CareMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [invEmail, setInvEmail] = useState("");
  const [role, setRole] = useState<ProRole>(defaultRole);
  const [perms, setPerms] = useState<Permissions>(DEFAULT_PERMS[defaultRole]);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (synthetic) return;
    let mounted = true;
    (async () => {
      try {
        setLoading(true);
        const data = await apiRequest("/api/care-team");
        if (mounted) setMembers(data.members ?? []);

        const urlParams = new URLSearchParams(window.location.search);
        const codeFromUrl = urlParams.get("code");

        if (codeFromUrl && mounted) {
          try {
            const response = await apiRequest("/api/care-team/connect", {
              method: "POST",
              body: JSON.stringify({ code: codeFromUrl }),
            });
            setMembers((prev) => [response.member, ...prev]);
            alert("✅ Successfully accepted invitation! Welcome to the Studio.");
            window.history.replaceState({}, "", "/care-team");
          } catch (e: any) {
            setError(e?.message ?? t(`${ns}.errors.loadFailed`));
          }
        }
      } catch (e: any) {
        if (mounted) setError(e?.message ?? t(`${ns}.errors.loadFailed`));
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [synthetic, ns, t]);

  useEffect(() => {
    setPerms(DEFAULT_PERMS[role]);
  }, [role]);

  async function inviteByEmail() {
    if (synthetic) return;
    setError(null);
    setSuccessMsg(null);
    if (!invEmail.trim()) {
      setError(t(`${ns}.errors.emailRequired`));
      return;
    }
    try {
      setLoading(true);
      const response = await apiRequest("/api/care-team/invite", {
        method: "POST",
        body: JSON.stringify({ email: invEmail, role, permissions: perms }),
      });
      setMembers((prev) => [response.member, ...prev]);
      const sentTo = invEmail;
      setInvEmail("");
      setError(null);
      setSuccessMsg(t(`${ns}.toast.invitationSent`, { email: sentTo }));
      setTimeout(() => setSuccessMsg(null), 6000);
    } catch (e: any) {
      const fallbackKey = isClinician
        ? "physicianCareTeam.errors.inviteFailed"
        : "trainerCareTeam.errors.sendInviteFailed";
      setError(e?.message ?? t(fallbackKey));
    } finally {
      setLoading(false);
    }
  }

  // Availability
  type AvailStatus = "available" | "away" | "offline";
  const [availStatus, setAvailStatus] = useState<AvailStatus>(() => {
    const s = user?.availabilityStatus;
    return s === "available" || s === "away" || s === "offline" ? s : "available";
  });
  const [awayFromInput, setAwayFromInput] = useState<string>("");
  const [backAtInput, setBackAtInput] = useState<string>(
    user?.backAt ? user.backAt.slice(0, 10) : "",
  );
  const [availSaving, setAvailSaving] = useState(false);
  const [availSaved, setAvailSaved] = useState(false);

  useEffect(() => {
    if (user?.availabilityStatus) {
      const s = user.availabilityStatus;
      setAvailStatus(
        s === "available" || s === "away" || s === "offline" ? s : "available",
      );
    }
    if (user?.backAt) setBackAtInput(user.backAt.slice(0, 10));
  }, [user?.availabilityStatus, user?.backAt]);

  const updateAvailability = useCallback(
    async (status: AvailStatus) => {
      if (synthetic) return;
      setAvailStatus(status);
      setAvailSaving(true);
      setAvailSaved(false);
      try {
        await apiRequest("/api/professionals/me/availability", {
          method: "PATCH",
          body: JSON.stringify({
            status,
            backAt: backAtInput || null,
            awayFrom: awayFromInput || null,
          }),
        });
        setAvailSaved(true);
        setTimeout(() => setAvailSaved(false), 3000);
      } catch {
        setError(t(`${ns}.errors.availabilityFailed`));
      } finally {
        setAvailSaving(false);
      }
    },
    [backAtInput, awayFromInput, synthetic, ns, t],
  );

  const saveBackAt = useCallback(async () => {
    if (synthetic) return;
    setAvailSaving(true);
    setAvailSaved(false);
    try {
      await apiRequest("/api/professionals/me/availability", {
        method: "PATCH",
        body: JSON.stringify({
          status: availStatus,
          backAt: backAtInput || null,
          awayFrom: awayFromInput || null,
        }),
      });
      setAvailSaved(true);
      setTimeout(() => setAvailSaved(false), 3000);
    } catch {
      setError(t(`${ns}.errors.saveDatesFailed`));
    } finally {
      setAvailSaving(false);
    }
  }, [availStatus, backAtInput, awayFromInput, synthetic, ns, t]);

  const rosterPath = isClinician ? "/pro/physician-clients" : "/pro/clients";
  const activeHeadingKey = isClinician
    ? "physicianCareTeam.clinic.activePatients"
    : "trainerCareTeam.studio.activeClients";
  const viewAndManageKey = isClinician
    ? "physicianCareTeam.clinic.viewAndManage"
    : "trainerCareTeam.studio.viewAndManage";
  const portalButtonKey = isClinician
    ? "physicianCareTeam.clinic.portalButton"
    : "trainerCareTeam.studio.portalButton";
  const rolePlaceholderKey = isClinician
    ? "physicianCareTeam.invite.rolePlaceholder"
    : "trainerCareTeam.invite.chooseRole";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.6 }}
      className="min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 pb-safe-nav"
    >
      {isClinician && !synthetic && (
        <ProfessionalIntroOverlay type="physician" onEnter={() => {}} />
      )}

      <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 py-3 flex items-center gap-2">
            <Users className="h-5 w-5 text-orange-500 flex-shrink-0" />
            <h1 className="text-base font-bold text-white flex-1 min-w-0 truncate">
              {t(`${ns}.title`)}
            </h1>
          </div>
        </div>
      </MobileHeaderGuard>

      <div
        className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6 pb-8"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6rem)" }}
      >
        {syntheticContent}

        {!synthetic && (
          <>
            <div className="flex justify-end">
              <WalkthroughPageButton />
            </div>

            {/* Platform Features */}
            <GlassCard
              data-walkthrough-target="studio-care-explore"
              className="border border-orange-500/20"
            >
              <GlassCardContent className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">
                      {t(`${ns}.platform.explore`)}
                    </p>
                    <p className="text-xs text-white/50 mt-0.5 leading-snug">
                      {t(`${ns}.platform.description`)}
                    </p>
                  </div>
                  <PillButton onClick={() => setLocation("/learn")} className="shrink-0">
                    {t(`${ns}.platform.button`)}
                  </PillButton>
                </div>
              </GlassCardContent>
            </GlassCard>

            {/* Availability Status */}
            <GlassCard
              data-walkthrough-target="studio-care-availability"
              className="border border-white/10"
            >
              <GlassCardContent className="p-4 space-y-3">
                <div className="flex items-center gap-2">
                  {availStatus === "offline" ? (
                    <WifiOff className="h-4 w-4 text-white/50" />
                  ) : (
                    <Wifi className="h-4 w-4 text-orange-400" />
                  )}
                  <h2 className="text-base font-bold text-white">
                    {t(`${ns}.availability.title`)}
                  </h2>
                  {availSaving && (
                    <span className="text-xs text-white/40 ml-auto">
                      {t(`${ns}.availability.saving`)}
                    </span>
                  )}
                  {!availSaving && availSaved && (
                    <span className="text-xs text-green-400 ml-auto">
                      {t(`${ns}.availability.saved`)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(["available", "away", "offline"] as const).map((s) => (
                    <PillButton
                      key={s}
                      active={availStatus === s}
                      variant={s === "available" ? "emerald" : "amber"}
                      onClick={() => updateAvailability(s)}
                    >
                      {s === "available"
                        ? t(`${ns}.availability.available`)
                        : s === "away"
                        ? t(`${ns}.availability.away`)
                        : t(`${ns}.availability.offline`)}
                    </PillButton>
                  ))}
                </div>
                {availStatus === "away" && (
                  <div className="flex flex-col gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-white/60 w-12 shrink-0">
                        {t(`${ns}.availability.from`)}
                      </label>
                      <Input
                        type="date"
                        value={awayFromInput}
                        onChange={(e) => setAwayFromInput(e.target.value)}
                        onBlur={saveBackAt}
                        className="h-7 text-xs text-white bg-white/10 border-white/20 max-w-[160px]"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-white/60 w-12 shrink-0">
                        {t(`${ns}.availability.until`)}
                      </label>
                      <Input
                        type="date"
                        value={backAtInput}
                        onChange={(e) => setBackAtInput(e.target.value)}
                        onBlur={saveBackAt}
                        className="h-7 text-xs text-white bg-white/10 border-white/20 max-w-[160px]"
                      />
                    </div>
                  </div>
                )}
              </GlassCardContent>
            </GlassCard>
          </>
        )}

        {/* Pro Portal CTA */}
        <GlassCard
          data-walkthrough-target="studio-care-open"
          className="border border-orange-400/30 bg-orange-900/10"
        >
          <GlassCardContent className="p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-white font-semibold text-sm">{t(activeHeadingKey)}</p>
              <p className="text-white/60 text-xs mt-0.5">{t(viewAndManageKey)}</p>
            </div>
            <Button
              onClick={() => setLocation(rosterPath)}
              className="shrink-0 bg-orange-600 hover:bg-orange-700 text-white"
              data-testid="button-open-pro-portal"
            >
              <ExternalLink className="h-4 w-4 mr-2" />
              {t(portalButtonKey)}
            </Button>
          </GlassCardContent>
        </GlassCard>

        {/* Invite Client / Patient */}
        {!synthetic && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <GlassCard
              data-walkthrough-target="studio-care-invite"
              className="border-2 border-orange-500/40"
            >
              <GlassCardContent className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Mail className="h-5 w-5 text-orange-600" />
                  <h2 className="text-xl font-bold text-white">
                    {t(`${ns}.invite.title`)}
                  </h2>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-white/80">{t(`${ns}.invite.roleLabel`)}</Label>
                    <Select
                      value={role}
                      onValueChange={(v) => setRole(v as ProRole)}
                    >
                      <SelectTrigger className="bg-black/40 border-white/20 text-white">
                        <SelectValue placeholder={t(rolePlaceholderKey)} />
                      </SelectTrigger>
                      <SelectContent>
                        {!isClinician && (
                          <SelectItem value="trainer">
                            {t("careTeam.roles.trainer")}
                          </SelectItem>
                        )}
                        <SelectItem value="doctor">
                          {t(isClinician ? "physicianCareTeam.roles.doctor" : "careTeam.roles.doctor")}
                        </SelectItem>
                        <SelectItem value="np">
                          {t(isClinician ? "physicianCareTeam.roles.np" : "careTeam.roles.np")}
                        </SelectItem>
                        <SelectItem value="rn">
                          {t(isClinician ? "physicianCareTeam.roles.rn" : "careTeam.roles.rn")}
                        </SelectItem>
                        <SelectItem value="pa">
                          {t(isClinician ? "physicianCareTeam.roles.pa" : "careTeam.roles.pa")}
                        </SelectItem>
                        <SelectItem value="nutritionist">
                          {t(isClinician ? "physicianCareTeam.roles.nutritionist" : "careTeam.roles.nutritionist")}
                        </SelectItem>
                        <SelectItem value="dietitian">
                          {t(isClinician ? "physicianCareTeam.roles.dietitian" : "careTeam.roles.dietitian")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-white/80">{t(`${ns}.invite.emailLabel`)}</Label>
                    <Input
                      type="email"
                      value={invEmail}
                      onChange={(e) => setInvEmail(e.target.value)}
                      placeholder={t(`${ns}.invite.emailPlaceholder`)}
                      autoComplete="off"
                      className="bg-black/40 text-white border-white/20 placeholder:text-white/40"
                      data-testid="input-invite-email"
                    />
                  </div>
                </div>

                <Button
                  disabled={loading}
                  onClick={inviteByEmail}
                  className="w-full bg-lime-600 hover:bg-lime-600 text-white"
                  data-testid="button-send-invite"
                >
                  <UserPlus2 className="h-4 w-4 mr-2" />
                  {t(`${ns}.invite.sendInvite`)}
                </Button>
              </GlassCardContent>
            </GlassCard>
          </div>
        )}

        {successMsg && (
          <div className="rounded-xl border border-green-500/50 bg-green-900/30 text-green-100 p-3">
            {successMsg}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/50 bg-red-900/30 text-red-100 p-3">
            {error}
          </div>
        )}

        <div className="h-8" />
      </div>
    </motion.div>
  );
}
