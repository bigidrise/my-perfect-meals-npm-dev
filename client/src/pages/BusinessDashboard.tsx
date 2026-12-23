import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { useConsumerCopy as useHeadingCopy } from "@/i18n/useConsumerCopy";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { localizeBusinessApiError } from "@/lib/businessApiErrors";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useOrg } from "@/contexts/OrgContext";
import { getAuthHeaders } from "@/lib/auth";
import MemberClientAccountingModal from "@/components/business/MemberClientAccountingModal";
import { useToast } from "@/hooks/use-toast";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Users,
  UserPlus,
  Mail,
  Trash2,
  RefreshCw,
  Building2,
  Pencil,
  Check,
  X,
  Loader2,
  CheckCircle,
  Crown,
  BookOpen,
  ChevronRight,
  ChevronDown,
  Shield,
  FileText,
  DollarSign,
  AlertTriangle,
  ArrowLeft,
  Copy,
  ExternalLink,
  HelpCircle,
  MapPin,
} from "lucide-react";
import {
  awaitInFlightBusinessDashboardPrefetch,
  clearDashboardSnapshot,
  noteWorkspaceSelected,
  readDashboardSnapshot,
  writeDashboardSnapshot,
} from "@/lib/businessDashboardCache";
import OrganizationInvitationsAccess from "@/components/business/OrganizationInvitationsAccess";
import OrganizationPaidContinuation from "@/components/business/OrganizationPaidContinuation";
import OrganizationPaidOnboarding from "@/components/business/OrganizationPaidOnboarding";
import { OrganizationAccessCard } from "@/components/OrganizationAccessCard";
import BusinessPilotWindowNotice from "@/components/business/BusinessPilotWindowNotice";
import GuidedBusinessPilot from "@/components/business/GuidedBusinessPilot";

interface BusinessData {
  workspace: {
    organizationId: string;
    locationId: string;
    locationName: string;
  };
  business: {
    id: string;
    name: string;
    status: string;
    plan: string;
    independentClientPolicy?: string;
  };
  commercialAccess?: {
    paidActivationVerified?: boolean;
    state: "pilot_active" | "commercially_active" | "commercial_required";
    startedAt: string | null;
    endsAt: string | null;
  };
  pilot?: {
    id: string;
    status: string;
    professionalCapacity: number;
    clientCapacity: number;
    durationDays: number;
    pilotStartAt: string | null;
    pilotEndAt: string | null;
  } | null;
  members: {
    id: string;
    userId: string;
    role: string;
    status: string;
    joinedAt: string;
    name?: string;
    email?: string;
    planLost?: boolean;
  }[];
  invitations: {
    id: string;
    email: string;
    role: string;
    token: string;
    expiresAt: string;
  }[];
  planLostCount?: number;
  signupSource?: string | null;
  clientInvitations?: {
    id: string;
    email: string;
    token: string;
    programName: string | null;
    trialDays: number | null;
    status: string;
    createdAt: string;
    expiresAt: string;
    acceptedAt: string | null;
    inviterName: string | null;
  }[];
  clients?: {
    id: string;
    name: string | null;
    email: string | null;
    status: string;
    joinedAt: string | null;
  }[];
  organizationPolicies?: {
    requireAcademy: boolean;
    requireProfessionalVerification: boolean;
  };
}

interface WorkspaceOption {
  id: string;
  name: string;
  role: string;
  locations: Array<{ id: string; name: string; role: string; isDefault: boolean }>;
}

interface ActiveWorkspace {
  organizationId: string;
  organizationName: string;
  locationId: string;
  locationName: string;
}

interface MembershipData {
  membership: {
    role: string;
    businessName: string;
    joinedAt: string;
    independentClientPolicy?: string;
  };
}

interface OrganizationAffiliateSummary {
  hasLinkedRewardful: boolean;
  canManage: boolean;
  organizationId: string;
}

const DEFAULT_BUSINESS_NAME = "My Business Team";
interface DashboardSnapshot {
  userId: string;
  savedAt: number;
  workspaceOptions: WorkspaceOption[];
  activeWorkspace: ActiveWorkspace | null;
  ownerData: BusinessData | null;
  memberData: MembershipData | null;
  viewMode: "owner" | "admin" | "member" | "none" | null;
  affiliateSummary: OrganizationAffiliateSummary | null;
}

export default function BusinessDashboard() {
  const { t: translateHeading } = useHeadingCopy();
  const { user, refreshUser } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t, i18n } = useTranslation();
  const displayLanguage = (i18n.resolvedLanguage || i18n.language || "en").startsWith("es")
    ? "es"
    : "en-US";

  const localizedRole = (role?: string | null) => {
    if (!role) return t("businessDashboard.workspace.authorizedMember");
    const supported = ["owner", "admin", "coach", "trainer", "physician", "staff", "nurse", "provider", "member", "billing_admin"];
    return t(`businessDashboard.roles.${supported.includes(role) ? role : "unknown"}`);
  };

  const localizedStatus = (status: string) => {
    const supported = ["active", "inactive", "pending", "expired", "accepted", "cancelled"];
    return t(`businessDashboard.statuses.${supported.includes(status) ? status : "unknown"}`);
  };

  const ROLE_OPTIONS = [
    { value: "admin", label: localizedRole("admin") },
    { value: "coach", label: t("businessDashboard.roles.coach") },
    { value: "trainer", label: t("businessDashboard.roles.trainer") },
    { value: "physician", label: t("businessDashboard.roles.physician") },
    { value: "staff", label: t("businessDashboard.roles.staff") },
  ];
  const PILOT_ROLE_OPTIONS = [
    { value: "nurse", label: localizedRole("nurse") },
    { value: "provider", label: localizedRole("provider") },
    { value: "coach", label: localizedRole("coach") },
    { value: "staff", label: localizedRole("staff") },
  ];

  const POLICY_OPTIONS = [
    {
      value: "org_only",
      label: t("businessDashboard.policies.orgOnly"),
      description: t("businessDashboard.policies.orgOnlyDesc"),
    },
    {
      value: "allowed_with_disclosure",
      label: t("businessDashboard.policies.withDisclosure"),
      description: t("businessDashboard.policies.withDisclosureDesc"),
    },
    {
      value: "allowed",
      label: t("businessDashboard.policies.free"),
      description: t("businessDashboard.policies.freeDesc"),
    },
  ];

  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const fromCheckout = params.get("checkout") === "success";
  const checkoutSessionId = params.get("session_id");

  const cachedSnapshot = !fromCheckout ? readDashboardSnapshot<DashboardSnapshot>(user?.id) : null;
  const [ownerData, setOwnerData] = useState<BusinessData | null>(cachedSnapshot?.ownerData ?? null);
  const [memberData, setMemberData] = useState<MembershipData | null>(cachedSnapshot?.memberData ?? null);
  // viewMode === null means the membership API has not yet responded.
  // INVARIANT: no membership-status-dependent UI (removal notices, member
  // banners, etc.) may render while viewMode is null. The loading guard below
  // enforces this by showing only a generic spinner until fetchData() resolves
  // and sets viewMode to "owner" | "member" | "none". Do not add any
  // membership-dependent JSX above or outside that guard.
  const [viewMode, setViewMode] = useState<"owner" | "admin" | "member" | "none" | null>(
    cachedSnapshot?.viewMode ?? null,
  );
  const isDesktop = useIsDesktop();
  const [loading, setLoading] = useState(!cachedSnapshot);
  const [polling, setPolling] = useState(fromCheckout && !checkoutSessionId);
  const [checkoutState, setCheckoutState] = useState<"verifying" | "needs_attention" | "complete">("verifying");
  const [checkoutAttempt, setCheckoutAttempt] = useState(0);
  const [checkoutError, setCheckoutError] = useState("");
  const [workspaceOptions, setWorkspaceOptions] = useState<WorkspaceOption[]>(
    cachedSnapshot?.workspaceOptions ?? [],
  );
  const [activeWorkspace, setActiveWorkspace] = useState<ActiveWorkspace | null>(
    cachedSnapshot?.activeWorkspace ?? null,
  );
  const [workspaceSelectionRequired, setWorkspaceSelectionRequired] = useState(false);
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [affiliateSummary, setAffiliateSummary] = useState<OrganizationAffiliateSummary | null>(
    cachedSnapshot?.affiliateSummary ?? null,
  );
  const [additionalClinicsOpen, setAdditionalClinicsOpen] = useState(false);

  // Setup screen state
  const [setupMode, setSetupMode] = useState(false);
  const [setupName, setSetupName] = useState("");
  const [savingSetup, setSavingSetup] = useState(false);

  // Invite modal (team member)
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("staff");
  const [inviteLoading, setInviteLoading] = useState(false);

  // Client invitation form
  const [clientInviteOpen, setClientInviteOpen] = useState(false);
  const [clientEmail, setClientEmail] = useState("");
  const [clientProgramName, setClientProgramName] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [clientTrialOption, setClientTrialOption] = useState("30");
  const [clientInviteLoading, setClientInviteLoading] = useState(false);

  const resolvedTrialDays = parseInt(clientTrialOption);

  const resetClientForm = () => {
    setClientEmail("");
    setClientProgramName("");
    setClientTrialOption("30");
  };

  // Actions
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [cancellingToken, setCancellingToken] = useState<string | null>(null);
  const [resendingToken, setResendingToken] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [savingName, setSavingName] = useState(false);

  // Client ownership policy
  const [policyValue, setPolicyValue] = useState<string>("allowed_with_disclosure");
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Organization Policies (requireAcademy, requireProfessionalVerification)
  const { org } = useOrg();
  const [orgPolicies, setOrgPolicies] = useState<{
    requireAcademy: boolean;
    requireProfessionalVerification: boolean;
  }>({
    requireAcademy: org.featureFlags.requireAcademy !== false,
    requireProfessionalVerification: org.featureFlags.requireProfessionalVerification !== false,
  });
  const [savingOrgPolicies, setSavingOrgPolicies] = useState(false);
  const [confirmVerifOff, setConfirmVerifOff] = useState(false);

  // Launch guide checklist
  const [launchGuideDismissed, setLaunchGuideDismissed] = useState(
    () => localStorage.getItem("mpm.dismiss.orgLaunchGuide") === "1"
  );
  const dismissLaunchGuide = () => {
    localStorage.setItem("mpm.dismiss.orgLaunchGuide", "1");
    setLaunchGuideDismissed(true);
  };

  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollCount = useRef(0);

  useEffect(() => {
    document.title = t("businessDashboard.notifications.documentTitle");
    return () => { document.title = "My Perfect Meals"; };
  }, [t]);

  useEffect(() => {
    if (ownerData?.business?.independentClientPolicy) {
      setPolicyValue(ownerData.business.independentClientPolicy);
    }
  }, [ownerData]);

  useEffect(() => {
    if (ownerData?.organizationPolicies) {
      setOrgPolicies(ownerData.organizationPolicies);
    }
  }, [
    ownerData?.workspace.organizationId,
    ownerData?.organizationPolicies?.requireAcademy,
    ownerData?.organizationPolicies?.requireProfessionalVerification,
  ]);

  const handleToggleOrgPolicy = async (flag: "requireAcademy" | "requireProfessionalVerification", value: boolean) => {
    setSavingOrgPolicies(true);
    const next = { ...orgPolicies, [flag]: value };
    setOrgPolicies(next); // optimistic
    try {
      const res = await fetch("/api/business/org-policies", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ [flag]: value }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrgPolicies(orgPolicies); // revert on error
        toast({ title: t("businessDashboard.errors.couldNotSavePolicy"), description: localizeBusinessApiError(data, t, "policy"), variant: "destructive" });
        return;
      }
      toast({ title: t("businessDashboard.success.policySaved"), description: t("businessDashboard.success.policyUpdated") });
    } catch {
      setOrgPolicies(orgPolicies);
      toast({ title: t("common.error"), description: t("businessDashboard.errors.policyError"), variant: "destructive" });
    } finally {
      setSavingOrgPolicies(false);
    }
  };

  const handleSavePolicy = async () => {
    setSavingPolicy(true);
    try {
      const res = await fetch("/api/business/policy", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ policy: policyValue }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: t("businessDashboard.errors.couldNotSavePolicy"), description: localizeBusinessApiError(data, t, "policy"), variant: "destructive" });
        return;
      }
      toast({ title: t("businessDashboard.notifications.policyUpdated"), description: t("businessDashboard.success.policyUpdatedClient") });
      fetchData();
    } catch {
      toast({ title: t("common.error"), description: t("businessDashboard.errors.policyError"), variant: "destructive" });
    } finally {
      setSavingPolicy(false);
    }
  };

  const fetchSeqRef = useRef(0);

  const fetchData = async (): Promise<boolean> => {
    const seq = ++fetchSeqRef.current;
    try {
      const authHeaders = { ...getAuthHeaders() };
      const loadAffiliateSummary = () => {
        // Load partner/Rewardful summary in the background so it never blocks
        // Active Organization or Organization Control Center from rendering.
        void fetch("/api/affiliate/dashboard", {
          headers: authHeaders,
          credentials: "include",
          cache: "no-store",
        })
          .then(async (res) => (res.ok ? res.json() : null))
          .then((summary) => {
            if (seq === fetchSeqRef.current) {
              setAffiliateSummary(summary);
              const existing = readDashboardSnapshot<DashboardSnapshot>(user?.id);
              if (existing) {
                writeDashboardSnapshot({ ...existing, affiliateSummary: summary, savedAt: Date.now() });
              }
            }
          })
          .catch(() => {
            if (seq === fetchSeqRef.current) {
              setAffiliateSummary(null);
            }
          });
      };

      // If OrganizationHub already started prefetching this exact workspace,
      // reuse its in-flight result instead of firing a duplicate /api/business/mine.
      const prefetched = await awaitInFlightBusinessDashboardPrefetch<DashboardSnapshot>(user?.id);
      if (seq !== fetchSeqRef.current) return false;
      if (prefetched?.ownerData && prefetched.activeWorkspace && prefetched.viewMode) {
        setWorkspaceOptions(prefetched.workspaceOptions ?? []);
        setActiveWorkspace(prefetched.activeWorkspace);
        setWorkspaceSelectionRequired(false);
        setOwnerData(prefetched.ownerData);
        setViewMode(prefetched.viewMode);
        if (prefetched.affiliateSummary) {
          setAffiliateSummary(prefetched.affiliateSummary);
        }
        if (prefetched.ownerData.business?.name === DEFAULT_BUSINESS_NAME) {
          setSetupMode(true);
        }
        loadAffiliateSummary();
        return true;
      }

      // Single-request fast path for owners/admins: /api/business/mine includes
      // the active workspace and authorized workspace options when available.
      const ownerRes = await fetch("/api/business/mine", {
        headers: authHeaders,
        credentials: "include",
        cache: "no-store",
      });
      if (seq !== fetchSeqRef.current) return false;

      if (ownerRes.ok) {
        const json = await ownerRes.json();
        if (seq !== fetchSeqRef.current) return false;
        const hasBundledWorkspace =
          Boolean(json.workspace?.organizationId)
          && Boolean(json.workspace?.organizationName)
          && Boolean(json.workspace?.locationId)
          && Array.isArray(json.workspaceOptions);

        let resolvedOptions: WorkspaceOption[] = hasBundledWorkspace ? json.workspaceOptions : [];
        let resolvedWorkspace: ActiveWorkspace | null = hasBundledWorkspace
          ? {
              organizationId: json.workspace.organizationId,
              organizationName: json.workspace.organizationName,
              locationId: json.workspace.locationId,
              locationName: json.workspace.locationName,
            }
          : null;

        if (!hasBundledWorkspace) {
          const [optionsRes, activeRes] = await Promise.all([
            fetch("/api/business/workspace/options", {
              headers: authHeaders,
              credentials: "include",
              cache: "no-store",
            }),
            fetch("/api/business/workspace/active", {
              headers: authHeaders,
              credentials: "include",
              cache: "no-store",
            }),
          ]);
          if (seq !== fetchSeqRef.current) return false;
          if (optionsRes.ok) {
            const optionsJson = await optionsRes.json();
            if (seq !== fetchSeqRef.current) return false;
            resolvedOptions = Array.isArray(optionsJson.organizations) ? optionsJson.organizations : [];
          }
          if (!activeRes.ok) {
            const activeError = await activeRes.json().catch(() => ({}));
            if (seq !== fetchSeqRef.current) return false;
            clearDashboardSnapshot(user?.id);
            if (activeError.code === "WORKSPACE_SELECTION_REQUIRED") {
              setWorkspaceSelectionRequired(true);
              setViewMode("none");
              return false;
            }
            throw new Error(activeError.error || "Could not resolve workspace.");
          }
          const activeJson = await activeRes.json();
          if (seq !== fetchSeqRef.current) return false;
          resolvedWorkspace = activeJson.workspace;
        }

        const resolvedMode = json.callerRole === "admin" ? "admin" : "owner";
        setWorkspaceOptions(resolvedOptions);
        setActiveWorkspace(resolvedWorkspace);
        setWorkspaceSelectionRequired(false);
        setOwnerData(json);
        setViewMode(resolvedMode);
        if (json.business?.name === DEFAULT_BUSINESS_NAME) {
          setSetupMode(true);
        }
        if (user?.id && resolvedWorkspace) {
          writeDashboardSnapshot({
            userId: user.id,
            savedAt: Date.now(),
            workspaceOptions: resolvedOptions,
            activeWorkspace: resolvedWorkspace,
            ownerData: json,
            memberData: null,
            viewMode: resolvedMode,
            affiliateSummary: readDashboardSnapshot<DashboardSnapshot>(user.id)?.affiliateSummary ?? null,
          });
        }
        loadAffiliateSummary();
        return true;
      }

      // Non-owner/admin or workspace selection required: fetch workspace context and membership in parallel.
      const [optionsRes, activeRes, initialMemberRes] = await Promise.all([
        fetch("/api/business/workspace/options", {
          headers: authHeaders,
          credentials: "include",
          cache: "no-store",
        }),
        fetch("/api/business/workspace/active", {
          headers: authHeaders,
          credentials: "include",
          cache: "no-store",
        }),
        fetch("/api/business/membership", {
          headers: authHeaders,
          credentials: "include",
          cache: "no-store",
        }),
      ]);
      if (seq !== fetchSeqRef.current) return false;

      let resolvedOptions: WorkspaceOption[] = [];
      if (optionsRes.ok) {
        const optionsJson = await optionsRes.json();
        if (seq !== fetchSeqRef.current) return false;
        resolvedOptions = Array.isArray(optionsJson.organizations) ? optionsJson.organizations : [];
        setWorkspaceOptions(resolvedOptions);
      }
      if (!activeRes.ok) {
        const activeError = await activeRes.json().catch(() => ({}));
        if (seq !== fetchSeqRef.current) return false;
        clearDashboardSnapshot(user?.id);
        if (activeError.code === "WORKSPACE_SELECTION_REQUIRED") {
          setWorkspaceSelectionRequired(true);
          setViewMode("none");
          return false;
        }
        throw new Error(activeError.error || "Could not resolve workspace.");
      }
      const activeJson = await activeRes.json();
      if (seq !== fetchSeqRef.current) return false;
      const resolvedWorkspace: ActiveWorkspace = activeJson.workspace;
      setActiveWorkspace(resolvedWorkspace);
      setWorkspaceSelectionRequired(false);
      loadAffiliateSummary();

      let memberRes = initialMemberRes;

      // A 403 here can happen when the client's auth session is stale right
      // after accepting a re-invite (access tier not yet updated). Refresh
      // the user profile once and retry before giving up.
      if (memberRes.status === 403) {
        try { await refreshUser(); } catch { /* non-fatal */ }
        await new Promise((r) => setTimeout(r, 300));
        memberRes = await fetch("/api/business/membership", {
          headers: { ...getAuthHeaders() },
          credentials: "include",
          cache: "no-store",
        });
      }

      if (memberRes.ok) {
        const json = await memberRes.json();
        if (seq !== fetchSeqRef.current) return false;
        setMemberData(json);
        setViewMode("member");
        if (user?.id) {
          writeDashboardSnapshot({
            userId: user.id,
            savedAt: Date.now(),
            workspaceOptions: resolvedOptions,
            activeWorkspace: resolvedWorkspace,
            ownerData: null,
            memberData: json,
            viewMode: "member",
            affiliateSummary: null,
          });
        }
        return true;
      }

      if (seq === fetchSeqRef.current) {
        clearDashboardSnapshot(user?.id);
        setViewMode("none");
      }
      return false;
    } catch {
      if (seq === fetchSeqRef.current) {
        clearDashboardSnapshot(user?.id);
        setViewMode("none");
      }
      return false;
    }
  };

  const handleWorkspaceSwitch = async (organizationId: string, locationId: string) => {
    setSwitchingWorkspace(true);
    try {
      const response = await fetch("/api/business/workspace/select", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ organizationId, locationId }),
      });
      const body = await response.json();
      if (!response.ok) throw body;
      noteWorkspaceSelected(user?.id, organizationId, locationId);
      // Show this location's saved copy at once, if any, while it refreshes.
      const saved = readDashboardSnapshot<DashboardSnapshot>(user?.id);
      setActiveWorkspace(body.workspace);
      setOwnerData(null);
      setMemberData(null);
      setAffiliateSummary(null);
      if (saved) {
        setOwnerData(saved.ownerData);
        setMemberData(saved.memberData);
        setAffiliateSummary(saved.affiliateSummary);
        setViewMode(saved.viewMode);
      } else {
        setLoading(true);
      }
      const found = await fetchData();
      if (!found) throw new Error(t("businessDashboard.notifications.workspaceLoadFailed"));
    } catch (error: any) {
      toast({
        title: t("businessDashboard.workspace.switchFailed"),
        description: localizeBusinessApiError(error, t, "workspace"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setSwitchingWorkspace(false);
    }
  };

  const refreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!fromCheckout || !checkoutSessionId) return;
    let cancelled = false;
    const verifyCheckout = async () => {
      setCheckoutState("verifying");
      setCheckoutError("");
      for (let attempt = 0; attempt < 4 && !cancelled; attempt += 1) {
        try {
          const response = await fetch("/api/stripe/reconcile-checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            credentials: "include",
            body: JSON.stringify({ sessionId: checkoutSessionId }),
          });
          if (response.status === 403) {
            setCheckoutError("businessDashboard.payment.wrongAccount");
            break;
          }
          if (response.ok && (await response.json()).status === "active") {
            if (cancelled) return;
            const url = new URL(window.location.href);
            url.searchParams.delete("checkout");
            url.searchParams.delete("session_id");
            window.history.replaceState({}, "", url.pathname + url.search + url.hash);
            setPolling(false);
            setCheckoutState("complete");
            void refreshUser().catch(() => {});
            void fetchData();
            return;
          }
        } catch {
          // The checkout session stays in the URL so the owner can retry safely.
        }
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        }
      }
      if (!cancelled) setCheckoutState("needs_attention");
    };
    void verifyCheckout();
    return () => { cancelled = true; };
  }, [checkoutAttempt]);

  useEffect(() => {
    const init = async () => {
      const found = await fetchData();
      setLoading(false);

      // If came from checkout and business not ready yet, poll for up to 30s
      if (!found && fromCheckout && !checkoutSessionId) {
        setPolling(true);
        const tryAgain = async () => {
          pollCount.current += 1;
          if (pollCount.current > 15) {
            setPolling(false);
            return;
          }
          const ok = await fetchData();
          if (ok) {
            setPolling(false);
          } else {
            pollRef.current = setTimeout(tryAgain, 2000);
          }
        };
        pollRef.current = setTimeout(tryAgain, 2000);
      }
    };
    init();

    // Auto-refresh owner dashboard every 30s so accepted invites appear without manual reload
    refreshIntervalRef.current = setInterval(() => {
      fetchData();
    }, 30000);

    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
      if (refreshIntervalRef.current) clearInterval(refreshIntervalRef.current);
    };
  }, []);

  const handleSaveSetup = async () => {
    if (setupName.trim().length < 2) {
      toast({ title: t("businessDashboard.errors.nameTooShort"), description: t("businessDashboard.errors.enterTwoChars"), variant: "destructive" });
      return;
    }
    setSavingSetup(true);
    try {
      const res = await fetch("/api/business/name", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ name: setupName.trim() }),
      });
      if (res.ok) {
        setSetupMode(false);
        await fetchData();
        // Clean up URL without reload
        window.history.replaceState({}, "", "/business-dashboard");
      } else {
        const json = await res.json().catch(() => ({}));
        toast({
          title: t("common.error"),
          description: localizeBusinessApiError(json, t, "organizationSetup"),
          variant: "destructive",
        });
      }
    } catch {
      toast({ title: t("common.error"), description: localizeBusinessApiError(undefined, t, "organizationSetup"), variant: "destructive" });
    } finally {
      setSavingSetup(false);
    }
  };

  const handleInvite = async () => {
    if (!inviteEmail.includes("@")) {
      toast({ title: t("businessDashboard.errors.invalidEmail"), description: t("businessDashboard.errors.enterValidEmail"), variant: "destructive" });
      return;
    }
    setInviteLoading(true);
    try {
      const pilotId = ownerData?.pilot?.id;
      const res = await fetch(pilotId ? `/api/business/pilots/${pilotId}/invitations` : "/api/business/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify(pilotId
          ? { email: inviteEmail, populationType: "professional", participantRole: inviteRole }
          : { email: inviteEmail, role: inviteRole }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast({ title: t("businessDashboard.errors.inviteFailed"), description: localizeBusinessApiError(json, t, "teamInvite"), variant: "destructive" });
        return;
      }
      toast({ title: t("businessDashboard.success.invitationSent"), description: t("businessDashboard.notifications.teamEmailSent", { email: inviteEmail }) });
      setInviteOpen(false);
      setInviteEmail("");
      setInviteRole("staff");
      fetchData();
    } catch {
      toast({ title: t("common.error"), description: localizeBusinessApiError(undefined, t, "teamInvite"), variant: "destructive" });
    } finally {
      setInviteLoading(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    setRemovingId(memberId);
    try {
      const res = await fetch(`/api/business/members/${memberId}`, {
        method: "DELETE",
        headers: { ...getAuthHeaders() },
        credentials: "include",
      });
      if (res.ok) {
        toast({ title: t("businessDashboard.notifications.memberRemoved") });
        fetchData();
      } else {
        const json = await res.json();
        toast({ title: t("common.error"), description: localizeBusinessApiError(json, t, "removeMember"), variant: "destructive" });
      }
    } catch {
      toast({ title: t("common.error"), description: localizeBusinessApiError(undefined, t, "removeMember"), variant: "destructive" });
    } finally {
      setRemovingId(null);
    }
  };

  const handleClientInvite = async (deliveryMethod: "email" | "link") => {
    if (!clientEmail.includes("@")) {
      toast({ title: t("businessDashboard.notifications.validEmailRequired"), variant: "destructive" });
      return;
    }
    setClientInviteLoading(true);
    try {
      const pilotId = ownerData?.pilot?.id;
      const res = await fetch(pilotId ? `/api/business/pilots/${pilotId}/invitations` : "/api/business/invite", {
        method: "POST",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(pilotId ? {
          email: clientEmail,
          populationType: "client",
          participantRole: "client",
          participantName: clientProgramName.trim() || null,
          trialDays: resolvedTrialDays,
          sendEmail: deliveryMethod === "email",
        } : {
          email: clientEmail,
          invitationType: "client",
          trialDays: resolvedTrialDays,
          programName: clientProgramName.trim() || null,
          sendEmail: deliveryMethod === "email",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast({ title: t("businessDashboard.errors.inviteFailed"), description: localizeBusinessApiError(json, t, "clientInvite"), variant: "destructive" });
        return;
      }
      const link: string = json.inviteLink;
      if (deliveryMethod === "email") {
        toast({ title: t("businessDashboard.success.invitationSent"), description: t("businessDashboard.notifications.clientEmailSent", { email: clientEmail }) });
      } else {
        await navigator.clipboard.writeText(link);
        toast({ title: t("businessDashboard.notifications.linkCopied"), description: t("businessDashboard.notifications.shareLink") });
      }
      setClientInviteOpen(false);
      resetClientForm();
      fetchData();
    } catch {
      toast({ title: t("common.error"), description: localizeBusinessApiError(undefined, t, "clientInvite"), variant: "destructive" });
    } finally {
      setClientInviteLoading(false);
    }
  };

  const handleCancelInvite = async (token: string) => {
    setCancellingToken(token);
    try {
      const res = await fetch(`/api/business/invitations/${token}`, {
        method: "DELETE",
        headers: { ...getAuthHeaders() },
        credentials: "include",
      });
      if (res.ok) {
        toast({ title: t("businessDashboard.notifications.inviteCancelled") });
        fetchData();
      } else {
        const json = await res.json().catch(() => ({}));
        toast({
          title: t("common.error"),
          description: localizeBusinessApiError(json, t, "cancelInvite"),
          variant: "destructive",
        });
      }
    } catch {
      toast({ title: t("common.error"), description: localizeBusinessApiError(undefined, t, "cancelInvite"), variant: "destructive" });
    } finally {
      setCancellingToken(null);
    }
  };

  const handleResendInvite = async (token: string) => {
    setResendingToken(token);
    try {
      const res = await fetch(`/api/business/invitations/${token}/resend`, {
        method: "POST",
        headers: { ...getAuthHeaders() },
        credentials: "include",
      });
      if (res.ok) {
        toast({ title: t("businessDashboard.notifications.inviteResent") });
        fetchData();
      } else {
        const json = await res.json().catch(() => ({}));
        toast({ title: t("businessDashboard.notifications.resendFailedTitle"), description: localizeBusinessApiError(json, t, "resendInvite"), variant: "destructive" });
      }
    } catch {
      toast({ title: t("common.error"), description: localizeBusinessApiError(undefined, t, "resendInvite"), variant: "destructive" });
    } finally {
      setResendingToken(null);
    }
  };

  const handleSaveName = async () => {
    if (nameInput.trim().length < 2) return;
    setSavingName(true);
    try {
      const res = await fetch("/api/business/name", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ name: nameInput.trim() }),
      });
      if (res.ok) {
        toast({ title: t("businessDashboard.notifications.nameUpdated") });
        setEditingName(false);
        fetchData();
      } else {
        const json = await res.json().catch(() => ({}));
        toast({
          title: t("common.error"),
          description: localizeBusinessApiError(json, t, "saveName"),
          variant: "destructive",
        });
      }
    } catch {
      toast({ title: t("common.error"), description: localizeBusinessApiError(undefined, t, "saveName"), variant: "destructive" });
    } finally {
      setSavingName(false);
    }
  };

  // ── Polling / Loading screen ────────────────────────────────────────────────
  // INVARIANT: this guard must remain the first conditional render in this
  // component. It ensures that while `loading` is true (i.e. fetchData() has
  // not yet resolved) or while we are polling for a newly-created business,
  // only the generic spinner is displayed — never any UI that depends on
  // `viewMode`, `memberData`, or `ownerData`. This prevents a re-joined member
  // from briefly seeing stale removal-notice UI before the membership API
  // responds. Never hoist membership-status-dependent JSX above this block.
  if (loading || polling || (fromCheckout && checkoutSessionId && checkoutState !== "complete")) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 flex flex-col items-center justify-center px-4 text-center">
        {checkoutState === "needs_attention" && fromCheckout && checkoutSessionId ? (
          <div className="max-w-sm space-y-4">
            <AlertTriangle className="w-10 h-10 text-orange-400 mx-auto" />
            <h2 className="text-white text-lg font-bold">{translateHeading("Payment needs verification")}</h2>
            <p className="text-white/70 text-sm">
              {t(checkoutError || "businessDashboard.payment.verificationPending")}
            </p>
            <button
              className="rounded-lg bg-orange-500 px-5 py-2 text-black font-semibold"
              onClick={() => setCheckoutAttempt((attempt) => attempt + 1)}
            >
              {t("businessDashboard.payment.retryVerification")}
            </button>
          </div>
        ) : (
          <>
            <Loader2 className="w-10 h-10 text-orange-400 animate-spin mb-4" />
            {fromCheckout ? (
              <>
                <h2 className="text-white text-lg font-bold mb-1">{t("businessDashboard.settingUp")}</h2>
                <p className="text-white/50 text-sm">{t("businessDashboard.confirmingPayment")}</p>
              </>
            ) : (
              <p className="text-white/50 text-sm">{t("businessDashboard.loading")}</p>
            )}
          </>
        )}
      </div>
    );
  }

  // ── No business found (and not polling) ────────────────────────────────────
  if (workspaceSelectionRequired) {
    const locations = workspaceOptions.flatMap((organization) =>
      organization.locations.map((location) => ({ organization, location })));
    return (
      <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 flex items-center justify-center p-4">
        <Card className="w-full max-w-md bg-black/70 border border-orange-500/30 text-white p-5 space-y-4">
          <div>
            <h1 className="text-xl font-bold">{translateHeading("Select your workspace")}</h1>
            <p className="text-white/60 text-sm mt-1">
              {t("businessDashboard.workspace.choose")}
            </p>
          </div>
          <div className="space-y-2">
            {locations.map(({ organization, location }) => (
              <button
                key={location.id}
                disabled={switchingWorkspace}
                onClick={() => handleWorkspaceSwitch(organization.id, location.id)}
                className="w-full text-left rounded-xl border border-white/10 bg-white/5 px-4 py-3 hover:border-orange-400/40 disabled:opacity-50"
              >
                <span className="block font-semibold">{organization.name}</span>
                <span className="block text-sm text-white/55">{location.name}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  if (viewMode === "none" || viewMode === null) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 flex flex-col items-center justify-center px-4 text-center">
        <Building2 className="w-14 h-14 text-orange-400 mb-4" />
        <h2 className="text-white text-xl font-bold mb-2">{t("businessDashboard.noBusinessFound")}</h2>
        <p className="text-white/60 text-sm mb-6 max-w-xs">
          {t("businessDashboard.workspace.noBusinessDescription")}
        </p>
        <button
          className="px-5 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold transition-colors"
          onClick={() => setLocation("/pricing")}
        >
          {t("businessDashboard.controls.viewPlans")}
        </button>
      </div>
    );
  }

  // ── Member view (non-owner) ─────────────────────────────────────────────────
  if (viewMode === "member" && memberData) {
    const { membership } = memberData;
    const roleLabel = localizedRole(membership.role);

    return (
      <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 pb-24" style={{ paddingBottom: "max(6rem, calc(env(safe-area-inset-bottom) + 5rem))" }}>
        <div className="px-4 pb-10 max-w-lg mx-auto space-y-4" style={{ paddingTop: "1rem" }}>

          <div className="flex justify-end">
            <WalkthroughPageButton />
          </div>
          {/* Welcome banner */}
          <div data-walkthrough-target="org-member-welcome" className="bg-gradient-to-r from-orange-900/50 to-orange-700/30 border border-orange-500/20 rounded-2xl p-5 text-center">
            <Building2 className="w-10 h-10 text-orange-400 mx-auto mb-3" />
            <h2 className="text-white font-bold text-xl">{membership.businessName}</h2>
            <p className="text-orange-200 text-sm mt-1">
              {t("businessDashboard.memberView.welcome", { role: roleLabel })}
            </p>
            <div className="flex items-center justify-center gap-2 mt-3">
              <CheckCircle className="w-4 h-4 text-green-400" />
              <span className="text-green-300 text-sm font-medium">{t("businessDashboard.orgAccessActive")}</span>
            </div>
          </div>

          {/* Membership details */}
          <div className="bg-white/5 border border-white/10 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-white/75 text-sm">{t("businessDashboard.role")}</span>
              <Badge className="bg-orange-600/80 text-white border-0 text-xs">{roleLabel}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-white/75 text-sm">{t("businessDashboard.access")}</span>
              <span className="text-green-400 text-sm font-medium flex items-center gap-1">
                <CheckCircle className="w-3.5 h-3.5" /> {t("businessDashboard.memberView.access")}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-white/75 text-sm">{t("businessDashboard.joined")}</span>
              <span className="text-white/85 text-sm">
                {new Date(membership.joinedAt).toLocaleDateString(displayLanguage, { month: "long", day: "numeric", year: "numeric" })}
              </span>
            </div>
          </div>

          {/* Path to working with clients */}
          <div data-walkthrough-target="org-member-training" className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
            <h3 className="text-white font-bold text-base">
              {translateHeading("Your Path to Working with Clients")}
            </h3>
            <p className="text-white text-sm leading-relaxed">
              {t("businessDashboard.memberView.academyIntroduction")}
            </p>
            <p className="text-white text-sm leading-relaxed">
              {t("businessDashboard.memberView.certification")}
            </p>
            <p className="text-white text-sm leading-relaxed">
              {t("businessDashboard.memberView.studioSetup")}
            </p>
          </div>

          {/* Organization Policies */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <FileText className="w-4 h-4 text-orange-400 flex-shrink-0" />
              <h3 className="text-white font-bold text-base">{t("businessDashboard.orgPolicies")}</h3>
            </div>
            <p className="text-white text-sm leading-relaxed">
              {t("businessDashboard.memberView.policyIntroduction", { organization: membership.businessName })}
            </p>
            {membership.independentClientPolicy === "org_only" && (
              <div className="bg-red-900/20 border border-red-500/20 rounded-xl p-3">
                <p className="text-red-300 text-sm font-semibold mb-1">{t("businessDashboard.memberView.organizationOnly")}</p>
                <p className="text-white/80 text-xs leading-relaxed">
                  {t("businessDashboard.memberView.organizationOnlyDescription", { organization: membership.businessName })}
                </p>
              </div>
            )}
            {membership.independentClientPolicy === "allowed_with_disclosure" && (
              <div className="bg-yellow-900/20 border border-yellow-500/20 rounded-xl p-3">
                <p className="text-yellow-300 text-sm font-semibold mb-1">{t("businessDashboard.memberView.disclosure")}</p>
                <p className="text-white/80 text-xs leading-relaxed">
                  {t("businessDashboard.memberView.disclosureDescription", { organization: membership.businessName })}
                </p>
              </div>
            )}
            {(membership.independentClientPolicy === "allowed" || !membership.independentClientPolicy) && (
              <div className="bg-green-900/20 border border-green-500/20 rounded-xl p-3">
                <p className="text-green-300 text-sm font-semibold mb-1">{t("businessDashboard.memberView.personalAllowed")}</p>
                <p className="text-white/80 text-xs leading-relaxed">
                  {t("businessDashboard.memberView.personalAllowedDescription")}
                </p>
              </div>
            )}
          </div>

          {/* Client Ownership */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <Users className="w-4 h-4 text-orange-400 flex-shrink-0" />
              <h3 className="text-white font-bold text-base">{t("businessDashboard.clientOwnership")}</h3>
            </div>
            <p className="text-white text-sm leading-relaxed">
              {t("businessDashboard.memberView.ownershipIntroduction", { organization: membership.businessName })}
            </p>
            <div className="space-y-2">
              <div className="flex items-start gap-2.5">
                <div className="w-1.5 h-1.5 rounded-full bg-orange-400 mt-1.5 flex-shrink-0" />
                <p className="text-white text-sm leading-relaxed">
                  {t("businessDashboard.memberView.assignedClients")}
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <div className="w-1.5 h-1.5 rounded-full bg-orange-400 mt-1.5 flex-shrink-0" />
                <p className="text-white text-sm leading-relaxed">
                  {t("businessDashboard.memberView.personalClients")}
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <div className="w-1.5 h-1.5 rounded-full bg-orange-400 mt-1.5 flex-shrink-0" />
                <p className="text-white text-sm leading-relaxed">
                  {t("businessDashboard.memberView.leavingOrganization")}
                </p>
              </div>
            </div>
            <p className="text-white text-sm leading-relaxed pt-1">
              {t("businessDashboard.memberView.ownershipQuestions", { organization: membership.businessName })}
            </p>
          </div>

          {/* Studio unlock callout */}
          <div data-walkthrough-target="org-member-studio" className="bg-black/60 border border-orange-500/20 rounded-2xl p-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-orange-600/30 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Crown className="w-4 h-4 text-orange-400" />
              </div>
              <div className="flex-1">
                <p className="text-white text-sm font-semibold">
                  {t("businessDashboard.memberView.unlockStudio")}
                </p>
                <p className="text-orange-200/90 text-xs mt-1 leading-relaxed">
                  {t("businessDashboard.memberView.unlockDescription")}
                </p>
                <button
                  className="mt-3 w-full py-2.5 rounded-xl bg-orange-600 border border-orange-500/30 text-white text-sm font-semibold flex items-center justify-center gap-2"
                  onClick={() => setLocation("/academy")}
                >
                  {t("businessDashboard.memberView.launchAcademy")}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <p className="text-white/75 text-xs text-center px-4">
            {t("businessDashboard.memberView.ownerSettings")}
          </p>
        </div>
      </div>
    );
  }

  // ── Owner / Admin view ──────────────────────────────────────────────────────
  if (!ownerData) return null;
  // isAdminView: true when the caller is an Organization Admin (not the Owner).
  // Admins see the full day-to-day management dashboard.
  const isAdminView = viewMode === "admin";
  const { business, members, invitations } = ownerData;

  if (ownerData.commercialAccess?.state === "commercial_required") {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 flex flex-col items-center justify-center px-4 text-center">
        <div className="w-full max-w-sm space-y-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-orange-600/20 border border-orange-500/30">
            <Building2 className="w-8 h-8 text-orange-400" />
          </div>
          <div>
            <h2 className="text-white text-xl font-bold mb-2">{translateHeading("Commercial Access Required")}</h2>
            <p className="text-white/75 text-sm leading-relaxed">
              {t("businessDashboard.commercial.pilotEnded")}
            </p>
          </div>
          <div className="rounded-xl border border-white/15 bg-black/30 p-4 text-left space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-orange-300">
              {t("businessDashboard.commercial.included")}
            </p>
            <ul className="space-y-1.5 text-xs text-white/85">
              <li className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-orange-400 mt-0.5 shrink-0" />
                <span>{t("businessDashboard.commercial.consumerAccess")}</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-orange-400 mt-0.5 shrink-0" />
                <span>{t("businessDashboard.commercial.studioAccess")}</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-orange-400 mt-0.5 shrink-0" />
                <span>{t("businessDashboard.commercial.organizationAccess")}</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-orange-400 mt-0.5 shrink-0" />
                <span>{t("businessDashboard.commercial.foundingReferral")}</span>
              </li>
            </ul>
          </div>
          <OrganizationPaidContinuation businessId={business.id} />
          <button
            className="w-full py-2 rounded-xl bg-white/10 text-white/60 text-sm"
            onClick={() => setLocation("/business-organizations")}
          >
            <BackNavigationLabel label="Return to Organization Hub" />
          </button>
        </div>
      </div>
    );
  }

  // ── Pending billing (org provisioned but Stripe not yet completed) ──────────
  if (business.status === "pending_billing") {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 flex flex-col items-center justify-center px-4 text-center">
        <div className="w-full max-w-sm space-y-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-orange-600/20 border border-orange-500/30">
            <Building2 className="w-8 h-8 text-orange-400" />
          </div>
          <div>
            <h2 className="text-white text-xl font-bold mb-2">{translateHeading("Organization Account Approved")}</h2>
            <p className="text-white/60 text-sm leading-relaxed mb-1">
              {t("businessDashboard.payment.organizationReady")}
            </p>
            <p className="text-white/40 text-xs leading-relaxed">
              {t("businessDashboard.payment.billingConfirmed")}
            </p>
            <p className="text-orange-200 text-xs leading-relaxed mt-3">
              {t("businessDashboard.payment.alreadyPaid")}
            </p>
          </div>
          <button
            className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-semibold transition-colors"
            onClick={() => setLocation("/business/setup")}
          >
            {t("businessDashboard.payment.completeSubscription")}
          </button>
          <button
            className="w-full py-2 rounded-xl bg-white/10 text-white/60 text-sm"
            onClick={() => setLocation("/dashboard")}
          >
            <BackNavigationLabel label="Return to Dashboard" />
          </button>
        </div>
      </div>
    );
  }

  // ── First-time setup screen ─────────────────────────────────────────────────
  if (setupMode) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 flex flex-col items-center justify-center px-4">
        <div className="w-full max-w-sm space-y-6">
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-orange-600/20 border border-orange-500/20 mb-4">
              <Crown className="w-8 h-8 text-orange-400" />
            </div>
            <h1 className="text-white text-2xl font-bold">{translateHeading("Welcome to Your Organization")}</h1>
            <p className="text-white/60 text-sm mt-2">
              {t("businessDashboard.setup.active")}
            </p>
          </div>

          <Card className="bg-white/5 border border-orange-500/20 text-white p-5 space-y-4">
            <div className="flex items-center gap-2 text-orange-300 text-sm font-semibold">
              <CheckCircle className="w-4 h-4" />
              {t("businessDashboard.setup.ready")}
            </div>

            <div>
              <label className="text-white/70 text-xs font-semibold uppercase tracking-wide block mb-1.5">
                {t("businessDashboard.setup.name")}
              </label>
              <input
                className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2.5 text-white text-sm outline-none focus:border-orange-400 placeholder-white/30"
                placeholder={t("businessDashboard.setup.placeholder")}
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSaveSetup()}
                autoFocus
              />
            </div>

          </Card>

          <button
            className="w-full py-3.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-bold text-base transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            onClick={handleSaveSetup}
            disabled={savingSetup || setupName.trim().length < 2}
          >
            {savingSetup ? <><Loader2 className="w-5 h-5 animate-spin" /> {t("businessDashboard.controls.saving")}</> : t("businessDashboard.setup.submit")}
          </button>
        </div>
      </div>
    );
  }

  // ── Full owner dashboard ────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gradient-to-br from-black/80 via-orange-900/60 to-black/80 pb-24" style={{ paddingBottom: "max(6rem, calc(env(safe-area-inset-bottom) + 5rem))" }}>
      <div className="px-4 space-y-4 max-w-2xl mx-auto" style={{ paddingTop: "1rem" }}>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setLocation("/business-organizations")}
            className="inline-flex items-center gap-2 bg-transparent py-2 text-sm font-semibold text-orange-400 active:scale-[0.98]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {t("businessDashboard.workspace.hub")}
          </button>
          <WalkthroughPageButton />
        </div>
        <GuidedBusinessPilot />

        {activeWorkspace && (
          <Card data-walkthrough-target="org-workspace" className="bg-white/5 border border-orange-500/20 text-white p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <p className="text-white/50 text-xs font-semibold uppercase tracking-wide">{t("businessDashboard.workspace.active")}</p>
                <p className="mt-1 text-base font-bold">{activeWorkspace.organizationName}</p>
                <p className="mt-0.5 text-xs text-white/45">
                  {localizedRole(workspaceOptions.find((option) => option.id === activeWorkspace.organizationId)?.role)}
                </p>
              </div>
            </div>
            {workspaceOptions.reduce((count, option) => count + option.locations.length, 0) > 1 ? (
            <select
              value={`${activeWorkspace.organizationId}:${activeWorkspace.locationId}`}
              disabled={switchingWorkspace}
              onChange={(event) => {
                const [organizationId, locationId] = event.target.value.split(":");
                handleWorkspaceSwitch(organizationId, locationId);
              }}
              className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm text-white disabled:opacity-50"
            >
              {workspaceOptions.flatMap((organization) =>
                organization.locations.map((location) => (
                  <option key={location.id} value={`${organization.id}:${location.id}`}>
                    {organization.name} — {location.name}
                  </option>
                )))}
            </select>
            ) : (
              <p className="flex items-center gap-1.5 text-sm text-white/65">
                <MapPin className="h-4 w-4 text-orange-300" />
                {activeWorkspace.locationName}
              </p>
            )}
          </Card>
        )}

        {workspaceOptions.reduce((count, option) => count + option.locations.length, 0) === 1 && activeWorkspace && (
          <button
            type="button"
            onClick={() => setAdditionalClinicsOpen(true)}
            className="w-full text-left rounded-xl border border-orange-500/20 bg-white/5 p-4 text-white transition-colors hover:border-orange-400/40 hover:bg-white/[0.07]"
          >
            <span className="block text-xs font-semibold uppercase tracking-wide text-white/50">
              {t("businessDashboard.workspace.currentClinic")}
            </span>
            <span className="mt-1 block text-sm font-semibold">{activeWorkspace.locationName}</span>
            <span className="mt-2 block text-xs font-medium text-orange-300">
              {t("businessDashboard.workspace.addClinics")}
            </span>
          </button>
        )}

        <div id="organization-invitations-access" data-walkthrough-target="org-invitations">
          <BusinessPilotWindowNotice />
          <OrganizationInvitationsAccess
            businessId={ownerData.business.id}
            businessName={ownerData.business.name}
            pilot={ownerData.pilot ?? null}
            isDesktop={isDesktop}
            teamInvitations={ownerData.invitations}
            patientInvitations={ownerData.clientInvitations ?? []}
            onRefresh={fetchData}
          />
        </div>

        {/* Launch Guide Checklist — shown until dismissed */}
        {!launchGuideDismissed && (() => {
          const hasInvited = (ownerData?.invitations.length ?? 0) > 0 || (ownerData?.members.length ?? 1) > 1;
          return (
            <div className="bg-gradient-to-br from-orange-600/15 via-orange-600/8 to-transparent border border-orange-500/25 rounded-2xl p-4">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h2 className="text-white font-bold text-sm">{translateHeading("Launch Your Organization")}</h2>
                  <p className="text-white/75 text-xs mt-0.5">{t("businessDashboard.launch.description")}</p>
                </div>
                <button
                  onClick={dismissLaunchGuide}
                  className="text-white/70 text-xs active:text-white/60 transition-colors ml-3 mt-0.5 flex-shrink-0"
                >
                  {t("businessDashboard.controls.dismiss")}
                </button>
              </div>

              <div className="space-y-2.5">
                {[
                  { done: true, label: "businessDashboard.launch.subscription" },
                  { done: true, label: "businessDashboard.launch.organization" },
                  {
                    done: hasInvited,
                    label: "businessDashboard.launch.team",
                    action: () => document.getElementById("organization-invitations-access")?.scrollIntoView({ behavior: "smooth", block: "start" }),
                  },
                  {
                    done: (ownerData?.clientInvitations?.length ?? 0) > 0,
                    label: "businessDashboard.launch.client",
                    action: () => document.getElementById("organization-invitations-access")?.scrollIntoView({ behavior: "smooth", block: "start" }),
                  },
                  {
                    done: false,
                    label: "businessDashboard.launch.partner",
                    action: () => setLocation("/business-center/affiliate/dashboard?scope=organization&from=business"),
                  },
                ].map(({ done, label, action }) => (
                  <div key={label} className="flex items-center gap-2.5">
                    <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 border ${
                      done ? "bg-green-500/20 border-green-500/40" : "bg-white/5 border-white/20"
                    }`}>
                      {done ? (
                        <CheckCircle className="w-3 h-3 text-green-400" />
                      ) : (
                        <div className="w-2 h-2 rounded-full bg-white/20" />
                      )}
                    </div>
                    {action ? (
                      <button
                        onClick={action}
                        className={`text-sm flex-1 text-left ${done ? "text-white/65 line-through" : "text-white/80 underline decoration-white/20"}`}
                      >
                        {t(label)}
                      </button>
                    ) : (
                      <span className={`text-sm ${done ? "text-white/65 line-through" : "text-white/80"}`}>
                        {t(label)}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {hasInvited && (
                <button
                  onClick={dismissLaunchGuide}
                  className="mt-4 w-full py-2 rounded-xl bg-orange-600/30 border border-orange-500/30 text-orange-300 text-sm font-semibold active:opacity-80 transition-opacity"
                >
                  {t("businessDashboard.allSet")}
                </button>
              )}
            </div>
          );
        })()}

        {/* Partner & Revenue Center */}
        <button data-walkthrough-target="org-revenue"
          className="w-full flex items-center gap-3 p-3.5 rounded-xl bg-gradient-to-r from-orange-600/15 via-orange-600/10 to-transparent border border-orange-500/25 active:opacity-80 transition-opacity text-left"
          onClick={() => setLocation("/business-center/affiliate/dashboard?scope=organization&from=business")}
        >
          <div className="w-9 h-9 rounded-full bg-orange-600/20 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
            <DollarSign className="w-5 h-5 text-orange-400" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white text-sm font-semibold">{t("businessDashboard.overview.partnerRevenue")}</p>
            <p className="text-white/75 text-xs mt-0.5">{t("businessDashboard.overview.partnerSubtitle")}</p>
          </div>
          <ChevronRight className="w-4 h-4 text-white/30 flex-shrink-0" />
        </button>

        <InfoCallout title={t("businessDashboard.partnerEducation.title")}>
          <p>{t("businessDashboard.partnerEducation.referrals")}</p>
          <p className="mt-1.5">{t("businessDashboard.partnerEducation.promoCodes")}</p>
        </InfoCallout>


        {/* Business Name */}
        <Card data-walkthrough-target="org-business-name" className="bg-white/5 border border-orange-500/20 text-white p-4">
          <div className="flex items-center justify-between">
            {editingName ? (
              <div className="flex items-center gap-2 flex-1">
                <input
                  className="bg-white/10 border border-white/20 rounded-lg px-3 py-1.5 text-white text-sm flex-1 outline-none focus:border-orange-400"
                  value={nameInput}
                  aria-label={t("businessDashboard.controls.editName")}
                  onChange={(e) => setNameInput(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
                />
                <button className="p-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white disabled:opacity-50" onClick={handleSaveName} disabled={savingName} aria-label={t("common.save")} title={t("common.save")}>
                  {savingName ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                </button>
                <button className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white" onClick={() => setEditingName(false)} aria-label={t("common.cancel")} title={t("common.cancel")}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <Building2 className="w-5 h-5 text-orange-400 flex-shrink-0" />
                  <span className="font-semibold text-sm truncate">{business.name}</span>
                  {isAdminView && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-400/30 text-blue-300 text-xs font-medium flex-shrink-0">
                      <Shield className="w-3 h-3" />
                      {t("businessDashboard.roles.admin")}
                    </span>
                  )}
                </div>
                <button
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white/60 hover:text-white transition-colors flex-shrink-0"
                  onClick={() => { setNameInput(business.name); setEditingName(true); }}
                  aria-label={t("businessDashboard.controls.editName")}
                  title={t("businessDashboard.controls.editName")}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </Card>

        {/* Admin role explanation — shown only when viewing as admin */}
        {isAdminView && (
          <div className="flex items-start gap-2.5 px-1">
            <HelpCircle className="w-4 h-4 text-blue-400/70 flex-shrink-0 mt-0.5" />
            <p className="text-white/85 text-xs leading-relaxed">
              {t("businessDashboard.workspace.adminDescription")}
            </p>
          </div>
        )}

        <details
          key={`${user?.id}:${ownerData.workspace.organizationId}`}
          className="rounded-2xl bg-black/35 border border-orange-500/20 p-4"
        >
          <summary className="flex items-center gap-2 cursor-pointer text-white font-semibold">
            <Building2 className="w-5 h-5 text-orange-400 shrink-0" />
            {t("organizationAccess.title")}
            <ChevronDown className="w-4 h-4 ml-auto text-orange-300" />
          </summary>
          <div className="mt-4">
            <OrganizationAccessCard
              userId={user?.id}
              organizationId={ownerData.workspace.organizationId}
            />
          </div>
        </details>

        {/* Organization overview */}
        {!isAdminView && <OrganizationPaidOnboarding userId={user?.id ?? ""} organizationId={ownerData.workspace.organizationId} paidActivationVerified={ownerData.commercialAccess?.paidActivationVerified === true} affiliate={affiliateSummary} onOpenPartnerRevenue={() => setLocation("/business-center/affiliate/dashboard?scope=organization&from=business")} />}
        <Card className="bg-white/5 border border-orange-500/20 text-white p-4">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-orange-400" />
              <span className="font-semibold text-sm">{t("businessDashboard.overview.clientsTeam")}</span>
            </div>
          </div>
          <p className="mt-2 text-white text-sm leading-relaxed">
            {ownerData.commercialAccess?.state === "pilot_active"
              ? (ownerData.commercialAccess.endsAt
                ? t("businessDashboard.overview.pilotUntil", {
                    date: new Date(ownerData.commercialAccess.endsAt).toLocaleDateString(displayLanguage)
                  })
                : t("businessDashboard.overview.pilotActive"))
              : t("businessDashboard.overview.management")}
          </p>
        </Card>

        {/* Plan-lost alert banner */}
        {(ownerData.planLostCount ?? 0) > 0 && (
          <div className="bg-yellow-900/25 border border-yellow-500/30 rounded-xl p-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-yellow-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-yellow-300 text-sm font-semibold">
                {t("businessDashboard.people.planLost", { count: ownerData.planLostCount ?? 0 })}
              </p>
              <p className="text-yellow-200/90 text-xs mt-0.5 leading-relaxed">
                {t("businessDashboard.people.planLostDescription")}
              </p>
            </div>
          </div>
        )}

        {/* Active Members */}
        <div>
          <h2 data-walkthrough-target="org-team" className="text-white/70 text-xs font-semibold uppercase tracking-wide mb-2 px-1">
            {t("businessDashboard.people.teamCount", { count: members.length })}
          </h2>
          <div className="space-y-2">
            {members.map((m) => (
              <Card
                key={m.id}
                className={`text-white p-3 ${m.planLost ? "bg-yellow-900/15 border border-yellow-500/25" : "bg-white/5 border border-white/10"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    className="flex-1 min-w-0 text-left"
                    onClick={() => setSelectedMemberId(m.id)}
                  >
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium truncate">{m.name || m.email || t("businessDashboard.people.unknownName")}</p>
                      {m.planLost && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-yellow-500/20 text-yellow-300 text-xs font-medium flex-shrink-0">
                          <AlertTriangle className="w-3 h-3" />
                          {t("businessDashboard.statuses.noPlan")}
                        </span>
                      )}
                    </div>
                    <p className="text-white/75 text-xs truncate">{m.email || ""}</p>
                     <p className="text-green-400/80 text-xs mt-0.5">{t("businessDashboard.statuses.active")}</p>
                  </button>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Badge className={`text-xs border-0 ${m.role === "owner" ? "bg-orange-600/80 text-white" : "bg-white/10 text-white/70"}`}>
                      {localizedRole(m.role)}
                    </Badge>
                    <button
                      className="p-1.5 rounded-lg bg-white/10 text-white/60 transition-colors"
                      onClick={() => setSelectedMemberId(m.id)}
                      title={t("businessDashboard.controls.viewAccounting")}
                      aria-label={t("businessDashboard.controls.viewAccounting")}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    {m.role !== "owner" && !(viewMode === "admin" && m.role === "admin") && (
                      <button
                        className={`p-1.5 rounded-lg transition-colors disabled:opacity-40 ${m.planLost ? "bg-yellow-900/40 text-yellow-400" : "bg-red-900/30 text-red-400"}`}
                        onClick={() => handleRemoveMember(m.id)}
                        disabled={removingId === m.id}
                        title={m.planLost ? t("businessDashboard.controls.removeMemberNoPlan") : t("businessDashboard.controls.removeMember")}
                        aria-label={m.planLost ? t("businessDashboard.controls.removeMemberNoPlan") : t("businessDashboard.controls.removeMember")}
                      >
                        {removingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
            {members.length === 0 && (
              <p className="text-white/75 text-sm text-center py-4">{t("businessDashboard.people.noMembers")}</p>
            )}
          </div>
        </div>

        {/* Acquisition Source — shown only when recorded */}
        {ownerData?.signupSource && (
          <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10">
            <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0">
              <ExternalLink className="w-3.5 h-3.5 text-white/40" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white/75 text-xs">{t("businessDashboard.overview.acquisition")}</p>
              <p className="text-white/70 text-sm font-medium truncate">{ownerData.signupSource}</p>
            </div>
          </div>
        )}

        {/* Compact help shortcut for direct-entry layouts */}
        <button data-walkthrough-target="org-success"
          type="button"
          onClick={() => setLocation("/org-success-center")}
          className="inline-flex items-center gap-2 text-orange-300 text-sm font-semibold px-1 py-2"
        >
          <BookOpen className="w-4 h-4" />
          {t("businessDashboard.overview.successCenter")}
          <ChevronRight className="w-4 h-4" />
        </button>

        <details className="rounded-2xl bg-black/35 border border-orange-500/20 p-4">
          <summary data-walkthrough-target="org-policies" className="flex items-center gap-2 cursor-pointer text-white font-semibold text-base">
            <Shield className="w-5 h-5 text-orange-400 shrink-0" />
            {t("businessDashboard.orgPolicies")}
            <ChevronDown className="w-4 h-4 ml-auto text-orange-300" />
          </summary>
          <div className="mt-4 space-y-4">
        {/* Client Ownership Policy */}
        <Card className="bg-white/5 border border-orange-500/20 text-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-orange-400 flex-shrink-0" />
            <span className="font-semibold text-sm">{t("businessDashboard.ownership.title")}</span>
          </div>
          <p className="text-white text-sm leading-relaxed">
            {t("businessDashboard.ownership.description")}
          </p>
          <div className="space-y-2">
            {POLICY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors border ${
                  policyValue === opt.value
                    ? "bg-orange-600/25 border-orange-500/30"
                    : "bg-white/5 border-white/10"
                }`}
                onClick={() => setPolicyValue(opt.value)}
              >
                <span className={`block text-sm font-semibold ${policyValue === opt.value ? "text-white" : "text-white/80"}`}>
                  {opt.label}
                </span>
                <span className="block text-xs text-white/75 mt-0.5">{opt.description}</span>
              </button>
            ))}
          </div>
          {policyValue !== (ownerData?.business?.independentClientPolicy ?? "allowed_with_disclosure") && (
            <button
              className="w-full py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              onClick={handleSavePolicy}
              disabled={savingPolicy}
            >
              {savingPolicy ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> {t("businessDashboard.controls.saving")}</>
              ) : (
                <><Check className="w-4 h-4" /> {t("businessDashboard.controls.savePolicy")}</>
              )}
            </button>
          )}
          {policyValue === (ownerData?.business?.independentClientPolicy ?? "allowed_with_disclosure") && (
            <p className="text-white/70 text-xs text-center">{t("businessDashboard.ownership.active")}</p>
          )}
          <button
            className="w-full text-xs text-orange-400 text-center py-1"
            onClick={() => setLocation("/org-success-center")}
          >
            {t("businessDashboard.ownership.learn")}
          </button>
        </Card>

        <InfoCallout title={t("businessDashboard.ownership.helpTitle")}>
          <p>{t("businessDashboard.ownership.helpFirst")}</p>
          <p className="mt-1.5">{t("businessDashboard.ownership.helpSecond")}</p>
        </InfoCallout>

        {/* Organization Policies */}
        <Card className="bg-white/5 border border-orange-500/20 text-white p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-orange-400 flex-shrink-0" />
            <span className="font-semibold text-sm">{t("businessDashboard.orgPolicies")}</span>
          </div>
          <p className="text-white text-sm leading-relaxed">
            {t("businessDashboard.organizationPolicies.description")}
          </p>

          {/* Require Academy */}
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <p className="text-white text-sm font-medium">{t("businessDashboard.organizationPolicies.academyTitle")}</p>
                <p className="text-white/75 text-xs mt-0.5 leading-relaxed">
                  {t("businessDashboard.organizationPolicies.academyDescription")}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                disabled={savingOrgPolicies}
                onClick={() => handleToggleOrgPolicy("requireAcademy", true)}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${orgPolicies.requireAcademy ? "bg-orange-600 text-white" : "bg-white/5 text-white/75 border border-white/10"}`}
              >
                {t("businessDashboard.statuses.active")}
              </button>
              <button
                disabled={savingOrgPolicies}
                onClick={() => handleToggleOrgPolicy("requireAcademy", false)}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${!orgPolicies.requireAcademy ? "bg-white/15 text-white" : "bg-white/5 text-white/75 border border-white/10"}`}
              >
                {t("businessDashboard.statuses.inactive")}
              </button>
            </div>
          </div>

          <div className="h-px bg-white/10" />

          {/* Require Professional Verification */}
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <p className="text-white text-sm font-medium">{t("businessDashboard.organizationPolicies.verificationTitle")}</p>
                <p className="text-white/75 text-xs mt-0.5 leading-relaxed">
                  {t("businessDashboard.organizationPolicies.verificationDescription")}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                disabled={savingOrgPolicies}
                onClick={() => handleToggleOrgPolicy("requireProfessionalVerification", true)}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${orgPolicies.requireProfessionalVerification ? "bg-orange-600 text-white" : "bg-white/5 text-white/75 border border-white/10"}`}
              >
                {t("businessDashboard.statuses.active")}
              </button>
              <button
                disabled={savingOrgPolicies}
                onClick={() => !orgPolicies.requireProfessionalVerification
                  ? undefined
                  : setConfirmVerifOff(true)}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${!orgPolicies.requireProfessionalVerification ? "bg-white/15 text-white" : "bg-white/5 text-white/75 border border-white/10"}`}
              >
                {t("businessDashboard.statuses.inactive")}
              </button>
            </div>
          </div>
        </Card>

        <InfoCallout title={t("businessDashboard.organizationPolicies.responsibilityTitle")}>
          <p>{t("businessDashboard.organizationPolicies.platformResponsibility")}</p>
          <p className="mt-1.5">{t("businessDashboard.organizationPolicies.organizationResponsibility")}</p>
        </InfoCallout>

          </div>
        </details>

        {/* Confirmation: disable professional verification */}
        <Dialog open={confirmVerifOff} onOpenChange={setConfirmVerifOff}>
          <DialogContent className="bg-black/90 border border-orange-500/30 text-white max-w-sm mx-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-white text-base font-bold">{t("businessDashboard.organizationPolicies.confirmTitle")}</DialogTitle>
            </DialogHeader>
            <p className="text-white/70 text-sm leading-relaxed">
              {t("businessDashboard.organizationPolicies.confirmDescription")}
            </p>
            <div className="flex gap-3 mt-2">
              <button
                className="flex-1 py-2.5 rounded-xl bg-white/10 text-white text-sm font-semibold"
                onClick={() => setConfirmVerifOff(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                className="flex-1 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold"
                onClick={() => {
                  setConfirmVerifOff(false);
                  handleToggleOrgPolicy("requireProfessionalVerification", false);
                }}
              >
                {t("common.confirm")}
              </button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Pending Invitations */}
        {invitations.length > 0 && (
          <div>
            <h2 className="text-white/70 text-xs font-semibold uppercase tracking-wide mb-2 px-1">
              {t("businessDashboard.people.pendingCount", { count: invitations.length })}
            </h2>
            <div className="space-y-2">
              {invitations.map((inv) => (
                <Card key={inv.id} className="bg-white/5 border border-white/10 text-white p-3 flex items-center justify-between">
                  <div className="min-w-0 flex items-center gap-2">
                    <Mail className="w-4 h-4 text-white/75 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm truncate">{inv.email}</p>
                      <p className="text-white/75 text-xs">
                         {t("businessDashboard.people.pendingDetails", { role: localizedRole(inv.role) })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 ml-2 flex-shrink-0">
                    <button
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white/60 hover:text-white transition-colors disabled:opacity-40"
                      onClick={() => handleResendInvite(inv.token)}
                      disabled={resendingToken === inv.token}
                      title={t("businessDashboard.controls.resendInvite")}
                      aria-label={t("businessDashboard.controls.resendInvite")}
                    >
                      {resendingToken === inv.token ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      className="p-1.5 rounded-lg bg-red-900/30 hover:bg-red-900/50 text-red-400 transition-colors disabled:opacity-40"
                      onClick={() => handleCancelInvite(inv.token)}
                      disabled={cancellingToken === inv.token}
                      title={t("businessDashboard.controls.cancelInvite")}
                      aria-label={t("businessDashboard.controls.cancelInvite")}
                    >
                      {cancellingToken === inv.token ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}

      </div>

        {/* Client Invitations */}
        {(ownerData.clients?.length ?? 0) > 0 && (
          <div>
            <h2 className="text-white/70 text-xs font-semibold uppercase tracking-wide mb-2 px-1">
              {t("businessDashboard.people.clientCount", { count: ownerData.clients?.length ?? 0 })}
            </h2>
            <input
              type="search"
              value={clientSearch}
              onChange={(event) => setClientSearch(event.target.value)}
              placeholder={t("businessDashboard.people.searchClients")}
              className="w-full mb-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/35"
            />
            <div className="space-y-2">
              {ownerData.clients
                ?.filter((client) => {
                  const query = clientSearch.trim().toLowerCase();
                  if (!query) return true;
                  return `${client.name ?? ""} ${client.email ?? ""}`.toLowerCase().includes(query);
                })
                .map((client) => (
                <Card key={client.id} className="bg-white/5 border border-white/10 text-white p-3">
                  <p className="text-sm font-medium">{client.name || client.email || t("businessDashboard.people.client")}</p>
                  <p className="text-white/75 text-xs">{client.email || ""}</p>
                  <p className="text-green-400/80 text-xs mt-0.5">{t("businessDashboard.statuses.active")}</p>
                </Card>
              ))}
            </div>
          </div>
        )}

        {(() => {
          const clientInvites = ownerData.clientInvitations ?? [];
          return (
          <div>
            <h2 className="text-white/70 text-xs font-semibold uppercase tracking-wide mb-2 px-1">
              {t("businessDashboard.clientInvitations.count", { count: clientInvites.length })}
            </h2>
            <div className="mb-3">
              <InfoCallout title={t("businessDashboard.clientInvitations.helpTitle")}>
                <p>{t("businessDashboard.clientInvitations.helpFirst")}</p>
                <p className="mt-1.5">{t("businessDashboard.clientInvitations.helpSecond")}</p>
              </InfoCallout>
            </div>
            {clientInvites.length === 0 ? (
              <div className="bg-white/5 border border-white/10 rounded-xl p-5 text-center">
                <UserPlus className="w-7 h-7 text-white/20 mx-auto mb-2" />
                <p className="text-white/60 text-sm font-medium">{t("businessDashboard.clientInvitations.empty")}</p>
                <p className="text-white/75 text-xs mt-1 leading-relaxed max-w-xs mx-auto">
                  {t("businessDashboard.clientInvitations.emptyDescription")}
                </p>
                <button
                  className="mt-3 px-4 py-2 rounded-lg bg-orange-600/80 hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
                  onClick={() => document.getElementById("organization-invitations-access")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                >
                  {t("businessDashboard.clientInvitations.open")}
                </button>
              </div>
            ) : (
            <div className="space-y-2">
              {clientInvites.map((inv) => {
                const isPending = inv.status === "pending" && new Date(inv.expiresAt) > new Date();
                const isExpired = (inv.status === "expired") || (inv.status === "pending" && new Date(inv.expiresAt) <= new Date());
                const statusColor =
                  inv.status === "accepted" ? "text-green-400" :
                  isPending ? "text-blue-400" : "text-white/70";
                const statusLabel =
                  inv.status === "accepted" ? t("businessDashboard.statuses.active") :
                  isPending ? t("businessDashboard.statuses.pending") :
                  isExpired ? t("businessDashboard.statuses.expired") :
                  localizedStatus(inv.status);
                const programLabel = !inv.programName || inv.programName === "My Perfect Meals Complimentary Access"
                  ? t("businessDashboard.clientInvitations.defaultProgram")
                  : inv.programName;
                return (
                  <Card key={inv.id} className="bg-white/5 border border-white/10 text-white p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{inv.email}</p>
                        <p className="text-white/60 text-xs mt-0.5 truncate">{programLabel} · {t("businessDashboard.clientInvitations.days", { count: inv.trialDays ?? 30 })}</p>
                        {inv.inviterName && (
                          <p className="text-white/70 text-xs mt-0.5">{t("businessDashboard.clientInvitations.sentBy", { name: inv.inviterName })}</p>
                        )}
                        {isPending && (
                          <p className="text-white/70 text-xs mt-0.5">
                            {t("businessDashboard.clientInvitations.expires", { date: new Date(inv.expiresAt).toLocaleDateString(displayLanguage) })}
                          </p>
                        )}
                      </div>
                      <span className={`text-xs font-semibold flex-shrink-0 mt-0.5 ${statusColor}`}>{statusLabel}</span>
                    </div>
                    {inv.acceptedAt && (
                      <p className="text-white/70 text-xs mt-1.5">
                        {t("businessDashboard.clientInvitations.accepted", { date: new Date(inv.acceptedAt).toLocaleDateString(displayLanguage) })}
                      </p>
                    )}
                    {(isPending || isExpired) && (
                      <div className="flex items-center gap-2 mt-2 pt-2 border-t border-white/10">
                        <button
                          onClick={() => handleResendInvite(inv.token)}
                          disabled={resendingToken === inv.token || cancellingToken === inv.token}
                          className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 disabled:opacity-50 transition-colors"
                        >
                          {resendingToken === inv.token ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          {t("businessDashboard.controls.resend")}
                        </button>
                        {isPending && (
                          <>
                            <span className="text-white/20 text-xs">·</span>
                            <button
                              onClick={() => handleCancelInvite(inv.token)}
                              disabled={cancellingToken === inv.token || resendingToken === inv.token}
                              className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300 disabled:opacity-50 transition-colors"
                            >
                              {cancellingToken === inv.token ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <X className="w-3 h-3" />
                              )}
                              {t("common.cancel")}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
            )}
          </div>
          );
        })()}

      {/* Invite Modal */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="bg-gray-900 border border-orange-500/20 text-white max-w-sm mx-auto">
          <DialogHeader>
            <DialogTitle className="text-white">{t("businessDashboard.inviteTeamMember")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div>
              <label className="text-white/70 text-xs font-semibold uppercase tracking-wide block mb-1.5">{t("businessDashboard.invitationForm.email")}</label>
              <input
                type="email"
                className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2.5 text-white text-sm outline-none focus:border-orange-400 placeholder-white/30"
                placeholder="coach@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleInvite()}
              />
            </div>
            <div>
              <label className="text-white/70 text-xs font-semibold uppercase tracking-wide block mb-1.5">{t("businessDashboard.role")}</label>
              <div className="flex flex-wrap gap-2">
                {(ownerData?.pilot ? PILOT_ROLE_OPTIONS : ROLE_OPTIONS).map((r) => (
                  <button
                    key={r.value}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                      inviteRole === r.value ? "bg-orange-600 text-white" : "bg-white/10 text-white/70 hover:bg-white/15"
                    }`}
                    onClick={() => setInviteRole(r.value)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
            {!ownerData?.pilot && (
              <div className="rounded-lg border border-blue-400/20 bg-blue-500/10 px-3 py-2.5">
                <p className="text-xs leading-relaxed text-blue-100/80">
                  {t("businessDashboard.invitationForm.teamAccess")}
                </p>
              </div>
            )}
            <button
              className="w-full py-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              onClick={handleInvite}
              disabled={inviteLoading}
            >
              {inviteLoading ? <><Loader2 className="w-4 h-4 animate-spin" /> {t("businessDashboard.controls.sending")}</> : <><Mail className="w-4 h-4" /> {t("businessDashboard.controls.sendInvitation")}</>}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invite Client Modal */}
      <Dialog open={clientInviteOpen} onOpenChange={(open) => { setClientInviteOpen(open); if (!open) resetClientForm(); }}>
        <DialogContent className="bg-gray-900 border border-orange-500/20 text-white max-w-sm mx-auto">
          <DialogHeader>
            <DialogTitle className="text-white">{t("businessDashboard.inviteClient")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div>
              <label className="text-white/70 text-xs font-semibold uppercase tracking-wide block mb-1.5">{t("businessDashboard.invitationForm.clientEmail")}</label>
              <input
                type="email"
                className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2.5 text-white text-sm outline-none focus:border-orange-400 placeholder-white/30"
                placeholder="patient@example.com"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
              />
            </div>
            <>
                <div>
                  <label className="text-white/70 text-xs font-semibold uppercase tracking-wide block mb-1.5">
                    {t("businessDashboard.invitationForm.businessName")} <span className="text-white/70 normal-case font-normal">{t("businessDashboard.invitationForm.optional")}</span>
                  </label>
                  <input
                    type="text"
                    className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2.5 text-white text-sm outline-none focus:border-orange-400 placeholder-white/30"
                    placeholder={ownerData?.business?.name || t("businessDashboard.invitationForm.organizationPlaceholder")}
                    value={clientProgramName}
                    onChange={(e) => setClientProgramName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-white/70 text-xs font-semibold uppercase tracking-wide block mb-1.5">{t("businessDashboard.invitationForm.trialLength")}</label>
                  <div className="flex flex-wrap gap-2">
                    {["7", "14", "30"].map((d) => (
                      <button
                        key={d}
                        className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${clientTrialOption === d ? "bg-orange-600 text-white" : "bg-white/10 text-white/70 hover:bg-white/15"}`}
                        onClick={() => setClientTrialOption(d)}
                      >
                        {t("businessDashboard.invitationForm.days", { count: d })}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Invitation Preview */}
                <div className="bg-white/5 border border-white/10 rounded-xl p-4">
                  <p className="text-white/75 text-xs font-semibold uppercase tracking-wide mb-2">{t("businessDashboard.invitationForm.preview")}</p>
                  <div className="space-y-1.5">
                    {[
                      t("businessDashboard.invitationForm.complimentaryDays", { count: resolvedTrialDays }),
                      t("businessDashboard.invitationForm.secureLink"),
                      t("businessDashboard.invitationForm.emailRequired"),
                      t("businessDashboard.invitationForm.teamUnaffected"),
                      t("businessDashboard.invitationForm.accessEnds"),
                    ].map((item) => (
                      <div key={item} className="flex items-center gap-2">
                        <CheckCircle className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                        <span className="text-white/70 text-xs">{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
            </>
            {/* Invitation delivery options */}
            <div className="space-y-2">
              <button
                className="w-full py-3 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                onClick={() => handleClientInvite("email")}
                disabled={clientInviteLoading}
              >
                {clientInviteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                {t("businessDashboard.controls.sendInvitation")}
              </button>
              <button
                className="w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                onClick={() => handleClientInvite("link")}
                disabled={clientInviteLoading}
              >
                <Copy className="w-4 h-4" />
                {t("businessDashboard.controls.createCopyLink")}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={additionalClinicsOpen} onOpenChange={setAdditionalClinicsOpen}>
        <DialogContent className="bg-black/90 border border-orange-500/30 text-white max-w-sm mx-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-white text-base font-bold">{t("businessDashboard.workspace.addClinicTitle")}</DialogTitle>
          </DialogHeader>
          <p className="text-white/70 text-sm leading-relaxed">
            {t("businessDashboard.workspace.addClinicDescription")}
          </p>
          <button
            type="button"
            className="mt-2 w-full rounded-xl bg-orange-600 py-2.5 text-sm font-semibold text-white hover:bg-orange-500"
            onClick={() => setAdditionalClinicsOpen(false)}
          >
            {t("businessDashboard.controls.gotIt")}
          </button>
        </DialogContent>
      </Dialog>

      {selectedMemberId && (
        <MemberClientAccountingModal
          memberId={selectedMemberId}
          onClose={() => setSelectedMemberId(null)}
        />
      )}
    </div>
  );
}

// ── Inline educational callout ───────────────────────────────────────────────
// Collapsed by default; expands on tap to reveal plain-language explanation.
function InfoCallout({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] overflow-hidden">
      <button
        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left active:opacity-70 transition-opacity"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        type="button"
      >
        <HelpCircle className="w-3.5 h-3.5 text-orange-400/70 flex-shrink-0" />
        <span className="flex-1 text-xs font-medium text-white/80">{title}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-white/70 flex-shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 pt-0 space-y-2 border-t border-white/8">
          <div className="text-xs text-white/85 leading-relaxed pt-2.5">{children}</div>
        </div>
      )}
    </div>
  );
}
