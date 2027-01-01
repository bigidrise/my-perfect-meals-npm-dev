import ChefStudioEntry from "@/components/dashboard/ChefStudioEntry";
import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { useLocation } from "wouter";
import { useOrgFlag } from "@/contexts/OrgContext";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useRef, useCallback } from "react";
import { WorkspaceChooser } from "@/components/WorkspaceChooser";
import { motion } from "framer-motion";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { InformationModal } from "@/components/ui/universal-modal";
import { Button } from "@/components/ui/button";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import {
  Calculator,
  ShoppingCart,
  Lightbulb,
  Activity,
  User,
  TrendingUp,
  Flame,
  Camera,
  Heart,
  ChefHat,
  Refrigerator,
  MessageSquare,
  Send,
  Loader2,
  Globe,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Trash2,
  Lock,
  Play,
  Pause,
  Mic,
  Square,
  Video,
} from "lucide-react";
import { ProfileSheet } from "@/components/ProfileSheet";
import { MedicalSourcesInfo } from "@/components/MedicalSourcesInfo";
import { HubControlIcon } from "@/components/icons/HubControlIcon";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useCopilot } from "@/components/copilot/CopilotContext";
import { shouldAllowAutoOpen } from "@/components/copilot/CopilotRespectGuard";

import {
  hasActivePaidSubscription,
  hasPaidPlan,
} from "@/lib/subscriptionCheck";
import { useUpgradeModal } from "@/contexts/UpgradeModalContext";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { BugReportButton } from "@/components/BugReportButton";
import { ComplianceCard } from "@/components/dashboard/ComplianceCard";
import HydrationDashboardCard from "@/components/dashboard/HydrationDashboardCard";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import {
  getStudioMessageScrollDecision,
  isStudioMessageListNearBottom,
} from "@/lib/studioMessageScrollPolicy";
import { loadStudioVoicePlayback, StudioVoicePlaybackError } from "@/lib/studioVoicePlayback";
import { loadStudioVideoPlayback, StudioVideoPlaybackError } from "@/lib/studioVideoPlayback";
import StudioVideoMessageComposer from "@/components/pro/StudioVideoMessageComposer";
import { useProUnreadCount } from "@/hooks/useProUnreadCount";
import { PatternAlertBanner } from "@/components/PatternAlertBanner";
import { TipsBanner } from "@/components/TipsBanner";
import { useConsumerCopy as useTranslation } from "@/i18n/useConsumerCopy";
import InspirationCaptureModal from "@/components/InspirationCaptureModal";
import MacroScanModal from "@/components/MacroScanModal";
import { NutritionPersonalizationSummaryCard } from "@/components/protocol/NutritionPersonalizationSummaryCard";
import { GettingStartedCard } from "@/components/dashboard/GettingStartedCard";
import { useMyPerfectMenuBuilder } from "@/hooks/useMyPerfectMenuBuilder";
import { WhatsNewCard } from "@/components/WhatsNewCard";
import { TrialStatusCard } from "@/components/TrialStatusCard";
import { QuickStartPopover } from "@/components/QuickStartPopover";
import CoachCornerCard from "@/components/ace/CoachCornerCard";
import { COACHES_CORNER_ENABLED } from "@/features/coachCornerFlag";
import { developmentClientMessagingEnabled } from "@/features/clientMessagingFlag";
import { clientMessageSendError } from "@/lib/clientMessageSendError";
import {
  advanceClientInboxReadState,
  clientInboxReadKey,
  hasUnreadClientMessages,
  mergeClientInboxReadStates,
  readClientInboxState,
  type ClientInboxReadState,
} from "@/lib/clientInboxReadState";

interface FeatureCard {
  title: string;
  description: string;
  icon: any;
  route: string;
  size: "large" | "small";
  testId: string;
}

const todayMacros = { protein: 50, carbs: 150, fat: 70 };

export default function DashboardNew() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { data: effectiveMenuBuilder } = useMyPerfectMenuBuilder();
  const { toast } = useToast();
  const { t, i18n } = useTranslation("dashboard");
  const studioT = (key: string, options?: Record<string, unknown>) =>
    t(`studioMessages.${key}`, { ...options, ns: "translation" });
  const messageLocale = i18n.resolvedLanguage || i18n.language;
  const { requestUpgrade } = useUpgradeModal();
  const showMarketplace = useOrgFlag("partnerMarketplace");
  const [showScanner, setShowScanner] = useState(false);
  const [isGuidedMode, setIsGuidedMode] = useState(false);
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [showInspirationModal, setShowInspirationModal] = useState(false);
  const [lastRecipeScan, setLastRecipeScan] = useState<any>(() => {
    try { return JSON.parse(localStorage.getItem("mpm.recipe.lastScan") ?? "null"); } catch { return null; }
  });
  const { open: openCopilot } = useCopilot();
  const isDesktop = useIsDesktop();
  const [showMacroModal, setShowMacroModal] = useState(false);
  const handlePhotoLog = () => setShowMacroModal(true);

  // This page is Personal Space, even for an account that also owns a Studio.
  // Studio tools remain in their existing, independently authorized workspace.
  const showLegacyProfessionalMessaging = !developmentClientMessagingEnabled && !!(user?.professionalRole);
  const canUseClientInbox = developmentClientMessagingEnabled
    ? !!user?.id
    : !!user?.isProCare && !showLegacyProfessionalMessaging;
  const { data: providerConnection } = useQuery<{ connected: boolean }>({
    queryKey: ["/api/pro/connection-status", user?.id],
    queryFn: async () => {
      const response = await fetch(apiUrl("/api/pro/connection-status"), {
        headers: { ...getAuthHeaders() },
        credentials: "include",
        cache: "no-store",
      });
      if (!response.ok) return { connected: false };
      return response.json();
    },
    enabled: !!user?.id && showLegacyProfessionalMessaging,
    staleTime: 30_000,
    retry: false,
  });
  const hasProviderConnection = providerConnection?.connected === true;
  const proUnreadCount = useProUnreadCount();
  const [showWorkspaceChooser, setShowWorkspaceChooser] = useState(false);
  const [tabletOpen, setTabletOpen] = useState(false);
  const [tabletMessages, setTabletMessages] = useState<any[]>([]);
  const [tabletLoading, setTabletLoading] = useState(false);
  const [tabletError, setTabletError] = useState<string | null>(null);
  // Separate from load errors, which hide the message list.
  const [tabletTranslateError, setTabletTranslateError] = useState<string | null>(null);
  const [providerTranslateError, setProviderTranslateError] = useState<string | null>(null);
  const [tabletSendError, setTabletSendError] = useState<{
    message: string; retry: "text" | "voice" | null;
  } | null>(null);
  const reportTabletSendError = (message: string, retry: "text" | "voice" | null) => {
    if (developmentClientMessagingEnabled) setTabletSendError({ message, retry });
    else setTabletError(message);
  };
  const [tabletPlaybackError, setTabletPlaybackError] = useState<string | null>(null);
  const [tabletInput, setTabletInput] = useState("");
  const [tabletSending, setTabletSending] = useState(false);
  const [tabletTranslatingId, setTabletTranslatingId] = useState<string | null>(
    null,
  );
  const [tabletHasUnread, setTabletHasUnread] = useState(false);
  const [tabletHasNewMessagesBelow, setTabletHasNewMessagesBelow] = useState(false);
  const tabletScrollRef = useRef<HTMLDivElement>(null);
  const tabletTranslationCache = useRef(new Map<string, string>());
  const tabletInitialLoad = useRef(true);
  const tabletScrollNearBottomRef = useRef(true);
  const tabletPreviousMessageIdsRef = useRef<readonly string[] | null>(null);
  const tabletInitialScrollPendingRef = useRef(false);
  const [tabletPlayingId, setTabletPlayingId] = useState<string | null>(null);
  const tabletAudioRef = useRef<HTMLAudioElement | null>(null);
  const tabletVoiceUrlRevokeRef = useRef<(() => void) | null>(null);
  const [tabletRecording, setTabletRecording] = useState(false);
  const [tabletAudioBlob, setTabletAudioBlob] = useState<Blob | null>(null);
  const [tabletAudioMimeType, setTabletAudioMimeType] = useState("audio/webm");
  const [tabletVoiceSending, setTabletVoiceSending] = useState(false);
  const [tabletRecordingSec, setTabletRecordingSec] = useState(0);
  const tabletMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const tabletRecordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tabletStreamRef = useRef<MediaStream | null>(null);
  const [tabletVideoMode, setTabletVideoMode] = useState(false);
  const [tabletVideoUrls, setTabletVideoUrls] = useState<Record<string, string>>({});
  const [tabletOpenVideoId, setTabletOpenVideoId] = useState<string | null>(null);
  const tabletVideoUrlRevokeRef = useRef<Record<string, () => void>>({});
  const tabletVideoProgressSentAt = useRef<Record<string, number>>({});
  const tabletAccountRef = useRef(user?.id);
  const tabletFetchSequence = useRef(0);
  tabletAccountRef.current = user?.id;
  const tabletOpenRef = useRef(tabletOpen);
  tabletOpenRef.current = tabletOpen;
  const tabletSeenRef = useRef<ClientInboxReadState>({ latestAt: 0, ids: [] });
  const isCurrentTabletAccount = (id: string | undefined) =>
    id === tabletAccountRef.current;

  const markTabletRead = useCallback((messages: any[]) => {
    if (!developmentClientMessagingEnabled || !tabletAccountRef.current) return;
    const id = tabletAccountRef.current;
    const stored = readClientInboxState(localStorage, id);
    const combined = mergeClientInboxReadStates(stored, tabletSeenRef.current);
    tabletSeenRef.current = advanceClientInboxReadState(combined, messages);
    try {
      localStorage.setItem(clientInboxReadKey(id), JSON.stringify(tabletSeenRef.current));
    } catch {
      // Session memory still preserves read state when browser storage is unavailable.
    }
    setTabletHasUnread(hasUnreadClientMessages(messages, tabletSeenRef.current));
  }, []);

  useEffect(() => {
    if (!developmentClientMessagingEnabled) return;
    tabletFetchSequence.current++;
    tabletSeenRef.current = user?.id
      ? readClientInboxState(localStorage, user.id)
      : { latestAt: 0, ids: [] };
    setTabletMessages([]); setTabletOpen(false); setTabletHasUnread(false);
    setTabletError(null); setTabletPlaybackError(null); setTabletInput("");
    setTabletSendError(null);
    setTabletVideoMode(false); setTabletVideoUrls({}); setTabletOpenVideoId(null);
    setTabletHasNewMessagesBelow(false); setTabletSending(false);
    setTabletTranslatingId(null); setTabletVoiceSending(false);
    tabletInitialLoad.current = true;
    tabletPreviousMessageIdsRef.current = null;
    tabletTranslationCache.current.clear();
    tabletScrollNearBottomRef.current = true;
    tabletVideoProgressSentAt.current = {};
    Object.values(tabletVideoUrlRevokeRef.current).forEach(revoke => revoke());
    tabletVideoUrlRevokeRef.current = {};
    tabletAudioRef.current?.pause();
    tabletVoiceUrlRevokeRef.current?.();
    tabletVoiceUrlRevokeRef.current = null;
    setTabletPlayingId(null);
    if (tabletMediaRecorderRef.current) {
      tabletMediaRecorderRef.current.onstop = null;
      tabletMediaRecorderRef.current.ondataavailable = null;
      if (tabletMediaRecorderRef.current.state !== "inactive") tabletMediaRecorderRef.current.stop();
    }
    tabletMediaRecorderRef.current = null;
    tabletStreamRef.current?.getTracks().forEach(track => track.stop());
    if (tabletRecordingTimerRef.current) clearInterval(tabletRecordingTimerRef.current);
    setTabletRecording(false); setTabletAudioBlob(null); setTabletRecordingSec(0);
  }, [user?.id]);

  useEffect(() => () => {
    Object.values(tabletVideoUrlRevokeRef.current).forEach((revoke) => revoke());
  }, []);

  // Provider inbox — completely separate from client tablet
  const [providerOpen, setProviderOpen] = useState(false);
  const [providerMessages, setProviderMessages] = useState<any[]>([]);
  const [providerLoading, setProviderLoading] = useState(false);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [providerInput, setProviderInput] = useState("");
  const [providerSending, setProviderSending] = useState(false);
  const [providerHasUnread, setProviderHasUnread] = useState(false);
  const [providerHasNewMessagesBelow, setProviderHasNewMessagesBelow] = useState(false);
  const [providerTranslatingId, setProviderTranslatingId] = useState<string | null>(null);
  const providerScrollRef = useRef<HTMLDivElement>(null);
  const providerTranslationCache = useRef(new Map<string, string>());
  const providerInitialLoad = useRef(true);
  const providerScrollNearBottomRef = useRef(true);
  const providerPreviousMessageIdsRef = useRef<readonly string[] | null>(null);
  const providerInitialScrollPendingRef = useRef(false);
  const translationGeneration = useRef(0);

  useEffect(() => {
    setTabletMessages([]);
    setTabletInput("");
    setTabletError(null);
    setTabletOpen(false);
    setTabletHasUnread(false);
    setProviderMessages([]);
    setProviderInput("");
    setProviderError(null);
    setProviderOpen(false);
    setProviderHasUnread(false);
    setProviderHasNewMessagesBelow(false);
    setProviderSending(false);
    providerInitialLoad.current = true;
    providerPreviousMessageIdsRef.current = null;
    providerInitialScrollPendingRef.current = false;
    providerScrollNearBottomRef.current = true;
  }, [user?.id]);


  useEffect(() => {
    translationGeneration.current++;
    tabletTranslationCache.current.clear();
    providerTranslationCache.current.clear();
    setTabletTranslatingId(null);
    setProviderTranslatingId(null);
    setTabletMessages(prev => prev.map(entry => ({
      ...entry, translatedBody: undefined,
    })));
    setProviderMessages(prev => prev.map(entry => ({
      ...entry, translatedBody: undefined,
    })));
    setTabletTranslateError(null);
    setProviderTranslateError(null);
  }, [user?.id, messageLocale]);


  const fetchClientTablet = useCallback(async () => {
    const accountId = user?.id;
    const sequence = ++tabletFetchSequence.current;
    const isCurrent = () =>
      tabletAccountRef.current === accountId &&
      (!developmentClientMessagingEnabled || tabletFetchSequence.current === sequence);
    if (tabletInitialLoad.current) {
      setTabletLoading(true);
    }
    setTabletError(null);
    try {
      const res = await fetch(apiUrl("/api/client/tablet"), {
        headers: { ...getAuthHeaders() },
        credentials: "include",
        cache: "no-store",
      });
      if (!isCurrent()) return;
      if (!res.ok) {
        if (res.status === 401) {
          // This is a role/relationship-scoped inbox, not a session probe.
          // Its denial must not sign a Studio owner out of Personal Space.
          setTabletError("Client messages are unavailable for this account");
          return;
        }
        if (res.status === 403) {
          // The session is still valid; this account simply cannot read the
          // tablet endpoint. Do not turn a feature denial into a logout.
          setTabletError(developmentClientMessagingEnabled
            ? "No authorized messaging connection is available. You do not need a Studio account to receive messages from your connected professional."
            : "You do not have access to client messages");
          return;
        }
        if (res.status === 404) setTabletError("No active coach connection");
        else setTabletError("Failed to load messages");
        return;
      }
      const data = await res.json();
      if (!isCurrent()) return;
      const msgs = data.messages || [];
      setTabletMessages((prev) => {
        const prevMap = new Map(prev.map((m: any) => [m.id, m]));
        return msgs.map((m: any) => ({
          ...m,
          translatedBody: prevMap.get(m.id)?.body === m.body
            ? prevMap.get(m.id)?.translatedBody
            : undefined,
        }));
      });

      if (developmentClientMessagingEnabled) {
        if (!tabletOpenRef.current || !tabletScrollNearBottomRef.current) {
          setTabletHasUnread(hasUnreadClientMessages(msgs, tabletSeenRef.current));
        }
        return;
      }
      const lastSeenKey = "mpm.tablet.client.lastSeen";
      const lastSeen = localStorage.getItem(lastSeenKey);
      const coachMsgs = msgs.filter((m: any) => m.sender === "pro");
      if (coachMsgs.length > 0) {
        const latestTime = new Date(
          coachMsgs[coachMsgs.length - 1].createdAt,
        ).getTime();
        const seenTime = lastSeen ? parseInt(lastSeen, 10) : 0;
        setTabletHasUnread(latestTime > seenTime);
      } else {
        setTabletHasUnread(false);
      }
    } catch {
      if (isCurrent()) setTabletError("Failed to load messages");
    } finally {
      if (isCurrent()) {
        setTabletLoading(false);
        tabletInitialLoad.current = false;
      }
    }
  }, [user?.id]);

  const handleTabletSend = async () => {
    if (!canUseClientInbox) {
      setLocation("/pricing");
      return;
    }
    if (!tabletInput.trim() || tabletSending) return;
    const accountId = user?.id;
    const draft = tabletInput;
    setTabletSending(true);
    if (developmentClientMessagingEnabled) setTabletSendError(null);
    try {
      const res = await fetch(apiUrl("/api/client/tablet/message"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ body: draft.trim() }),
      });
      if (!isCurrentTabletAccount(accountId)) return;
      if (!res.ok) {
        if (developmentClientMessagingEnabled) {
          const message = await clientMessageSendError(res);
          if (isCurrentTabletAccount(accountId)) reportTabletSendError(message, "text");
          return;
        }
        if (res.status === 422) {
          const errData = await res.json().catch(() => ({}));
          setTabletError(errData.error || "Message blocked by content policy");
          return;
        }
        throw new Error("Failed to send");
      }
      const data = await res.json();
      if (!isCurrentTabletAccount(accountId)) return;
      setTabletMessages((prev) => [...prev, data.entry]);
      setTabletInput(current => developmentClientMessagingEnabled && current !== draft ? current : "");
    } catch {
      if (isCurrentTabletAccount(accountId)) reportTabletSendError(
        developmentClientMessagingEnabled ? "The message could not be sent. Your draft has been kept. Check the conversation before retrying." : "Failed to send message",
        "text",
      );
    } finally {
      if (isCurrentTabletAccount(accountId)) setTabletSending(false);
    }
  };

  const handleTabletTranslate = async (entry: any) => {
    const accountId = user?.id;
    if (!canUseClientInbox) {
      setLocation("/pricing");
      return;
    }
    if (tabletTranslatingId) return;
    const generation = translationGeneration.current;
    const isCurrentTranslation = () =>
      generation === translationGeneration.current;
    const cacheKey = JSON.stringify([entry.id, messageLocale, entry.body]);
    if (tabletTranslationCache.current.has(cacheKey)) {
      setTabletMessages((prev) =>
        prev.map((n: any) =>
          n.id === entry.id && n.body === entry.body
            ? {
                ...n,
                translatedBody: n.translatedBody
                  ? undefined
                  : tabletTranslationCache.current.get(cacheKey),
              }
            : n,
        ),
      );
      return;
    }
    setTabletTranslatingId(entry.id);
    setTabletTranslateError(null);
    try {
      const res = await fetch(apiUrl("/api/translate"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          content: { name: "Message", description: entry.body },
          targetLanguage: messageLocale, mode: "messaging",
        }),
      });
      if (!res.ok) throw new Error("Translation failed");
      const data = await res.json();
      if (!isCurrentTranslation()) return;
      if (!isCurrentTabletAccount(accountId)) return;
      const translated =
        data.translated?.description ?? data.description;
      if (typeof translated !== "string" || !translated.trim()) {
        throw new Error("Translation failed");
      }
      tabletTranslationCache.current.set(cacheKey, translated);
      setTabletMessages((prev) =>
        prev.map((n: any) =>
          n.id === entry.id && n.body === entry.body ? { ...n, translatedBody: translated } : n,
        ),
      );
    } catch {
      if (isCurrentTranslation()) setTabletTranslateError(studioT("translationFailed"));
    } finally {
      if (isCurrentTabletAccount(accountId)) if (isCurrentTranslation()) setTabletTranslatingId(null);
    }
  };

  const handleTabletDelete = async (entry: any) => {
    const accountId = user?.id;
    if (!canUseClientInbox) {
      setLocation("/pricing");
      return;
    }
    try {
      const res = await fetch(apiUrl(`/api/client/tablet/entry/${entry.id}`), {
        method: "DELETE",
        headers: { ...getAuthHeaders() },
        credentials: "include",
      });
      if (!isCurrentTabletAccount(accountId)) return;
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete message");
      }
      setTabletMessages((prev) => prev.filter((m: any) => m.id !== entry.id));
      if (entry.contentType === "video") {
        tabletVideoUrlRevokeRef.current[entry.id]?.();
        delete tabletVideoUrlRevokeRef.current[entry.id];
        setTabletOpenVideoId((current) => current === entry.id ? null : current);
        setTabletVideoUrls((current) => {
          const { [entry.id]: _, ...remaining } = current;
          return remaining;
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to delete message";
      if (isCurrentTabletAccount(accountId)) setTabletError(message);
    }
  };

  const handleTabletPlay = async (entry: any) => {
    const accountId = user?.id;
    if (tabletPlayingId === entry.id) {
      tabletAudioRef.current?.pause();
      tabletVoiceUrlRevokeRef.current?.();
      tabletVoiceUrlRevokeRef.current = null;
      setTabletPlayingId(null);
      return;
    }
    tabletAudioRef.current?.pause();
    tabletVoiceUrlRevokeRef.current?.();
    tabletVoiceUrlRevokeRef.current = null;
    setTabletPlayingId(entry.id);
    try {
      const source = await loadStudioVoicePlayback(
        `/api/client/tablet/audio/${entry.id}`,
        getAuthHeaders(),
      );
      if (!isCurrentTabletAccount(accountId)) {
        source.revoke();
        return;
      }
      const audio = new Audio(source.url);
      tabletAudioRef.current = audio;
      tabletVoiceUrlRevokeRef.current = source.revoke;
      audio.onended = () => {
        source.revoke();
        tabletVoiceUrlRevokeRef.current = null;
        setTabletPlayingId(null);
      };
      audio.onerror = () => {
        source.revoke();
        tabletVoiceUrlRevokeRef.current = null;
        setTabletError("Could not play audio");
        setTabletPlayingId(null);
      };
      await audio.play();
    } catch (error) {
      if (!isCurrentTabletAccount(accountId)) return;
      tabletVoiceUrlRevokeRef.current?.();
      tabletVoiceUrlRevokeRef.current = null;
      setTabletError(error instanceof StudioVoicePlaybackError
        ? error.message
        : "Could not load audio");
      setTabletPlayingId(null);
    }
  };

  const startTabletRecording = async () => {
    const accountId = user?.id;
    if (developmentClientMessagingEnabled) setTabletSendError(null);
    else setTabletError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        reportTabletSendError("Audio recording not supported in this browser", null);
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isCurrentTabletAccount(accountId)) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      tabletStreamRef.current = stream;

      let mimeType = "audio/webm;codecs=opus";
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "audio/webm";
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "audio/mp4;codecs=mp4a.40.2";
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "audio/mp4";
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "audio/m4a";
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "";

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      tabletMediaRecorderRef.current = recorder;
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
        setTabletAudioBlob(blob);
        setTabletAudioMimeType(mimeType || "audio/webm");
        stream.getTracks().forEach((t) => t.stop());
        tabletStreamRef.current = null;
        if (tabletRecordingTimerRef.current) {
          clearInterval(tabletRecordingTimerRef.current);
          tabletRecordingTimerRef.current = null;
        }
      };

      recorder.start(500);
      setTabletRecording(true);
      setTabletRecordingSec(0);
      tabletRecordingTimerRef.current = setInterval(() => {
        setTabletRecordingSec((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      if (err?.name === "NotAllowedError") {
        if (isCurrentTabletAccount(accountId)) reportTabletSendError("Microphone access denied — please allow it in your browser settings", null);
      } else {
        if (isCurrentTabletAccount(accountId)) reportTabletSendError("Could not start recording", null);
      }
    }
  };

  const stopTabletRecording = () => {
    tabletMediaRecorderRef.current?.stop();
    setTabletRecording(false);
    if (tabletRecordingTimerRef.current) {
      clearInterval(tabletRecordingTimerRef.current);
      tabletRecordingTimerRef.current = null;
    }
  };

  const discardTabletVoice = () => {
    setTabletAudioBlob(null);
    if (developmentClientMessagingEnabled) setTabletSendError(null);
    setTabletRecordingSec(0);
    tabletStreamRef.current?.getTracks().forEach((t) => t.stop());
    tabletStreamRef.current = null;
  };

  const sendTabletVoice = async () => {
    const accountId = user?.id;
    if (!tabletAudioBlob || tabletVoiceSending) return;
    setTabletVoiceSending(true);
    if (developmentClientMessagingEnabled) setTabletSendError(null);
    try {
      const formData = new FormData();
      const ext = tabletAudioMimeType.includes("webm") ? "webm"
        : tabletAudioMimeType.includes("ogg") ? "ogg"
        : tabletAudioMimeType.includes("mp4") || tabletAudioMimeType.includes("m4a") ? "m4a"
        : tabletAudioMimeType.includes("aac") ? "aac"
        : "webm";
      formData.append("audio", tabletAudioBlob, `voice-message.${ext}`);
      const res = await fetch(apiUrl("/api/client/tablet/voice-message"), {
        method: "POST",
        headers: { ...getAuthHeaders() },
        credentials: "include",
        body: formData,
      });
      if (!isCurrentTabletAccount(accountId)) return;
      if (!res.ok) {
        if (developmentClientMessagingEnabled) {
          const message = await clientMessageSendError(res);
          if (isCurrentTabletAccount(accountId)) reportTabletSendError(message, "voice");
          return;
        }
        const errData = await res.json().catch(() => ({}));
        setTabletError(errData.error || "Failed to send voice message");
        return;
      }
      const data = await res.json();
      if (!isCurrentTabletAccount(accountId)) return;
      setTabletMessages((prev) => [...prev, data.entry]);
      setTabletAudioBlob(null);
      setTabletRecordingSec(0);
    } catch {
      if (isCurrentTabletAccount(accountId)) reportTabletSendError(
        developmentClientMessagingEnabled ? "The voice message could not be sent. Your recording has been kept. Check the conversation before retrying." : "Failed to send voice message",
        "voice",
      );
    } finally {
      if (isCurrentTabletAccount(accountId)) setTabletVoiceSending(false);
    }
  };

  const loadTabletVideo = async (entry: any) => {
    const accountId = user?.id;
    setTabletPlaybackError(null);
    try {
      const source = await loadStudioVideoPlayback(
        `/api/client/tablet/video/${entry.id}/playback`,
        getAuthHeaders(),
      );
      if (developmentClientMessagingEnabled && accountId !== tabletAccountRef.current) {
        source.revoke();
        return;
      }
      tabletVideoUrlRevokeRef.current[entry.id]?.();
      tabletVideoUrlRevokeRef.current[entry.id] = source.revoke;
      setTabletVideoUrls((previous) => ({ ...previous, [entry.id]: source.url }));
      setTabletOpenVideoId(entry.id);
    } catch (error) {
      if (developmentClientMessagingEnabled && accountId !== tabletAccountRef.current) return;
      const message = error instanceof StudioVideoPlaybackError ? error.message : "Could not load video";
      if (developmentClientMessagingEnabled) setTabletPlaybackError(message);
      else setTabletError(message);
    }
  };

  const reportTabletVideoProgress = async (entry: any, element: HTMLVideoElement) => {
    const observedAtMs = Date.now();
    if (observedAtMs - (tabletVideoProgressSentAt.current[entry.id] || 0) < 1000) return;
    tabletVideoProgressSentAt.current[entry.id] = observedAtMs;
    try {
      const res = await fetch(apiUrl(`/api/client/tablet/video/${entry.id}/progress`), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          positionSec: element.currentTime,
          observedAtMs,
          isPlaying: !element.paused && !element.seeking,
          isSeeking: element.seeking,
          playbackRate: element.playbackRate,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.watchCompletedAt) {
        setTabletMessages((previous) => previous.map((message: any) =>
          message.id === entry.id
            ? { ...message, videoMediaState: "expiration_pending", videoWatchCompletedAt: data.watchCompletedAt, videoExpiresAt: data.expiresAt }
            : message,
        ));
      }
    } catch {}
  };

  // ── Provider inbox functions (fully independent) ──────────────────────────
  const fetchProviderTablet = useCallback(async () => {
    const accountId = user?.id;
    if (!accountId || tabletAccountRef.current !== accountId) return;
    const isCurrent = () => tabletAccountRef.current === accountId;
    if (providerInitialLoad.current) setProviderLoading(true);
    setProviderError(null);
    try {
      const res = await fetch(apiUrl("/api/client/tablet"), {
        headers: { ...getAuthHeaders() },
        credentials: "include",
      });
      if (!isCurrent()) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          // This endpoint is client-workspace-only. A professional can be
          // authenticated and still receive an access response here, so never
          // treat it as a revoked session or force a full-page sign-out.
          console.warn("⚠️ [DashboardNew] Provider tablet poll access denied; keeping the current session");
          setProviderError("Provider messages are unavailable for this account");
          return;
        }
        if (res.status === 404) setProviderError("No active provider connection");
        else setProviderError("Failed to load messages");
        return;
      }
      const data = await res.json();
      if (!isCurrent()) return;
      const msgs = data.messages || [];
      setProviderMessages((prev) => {
        const prevMap = new Map(prev.map((m: any) => [m.id, m]));
        return msgs.map((m: any) => ({
          ...m,
          translatedBody: prevMap.get(m.id)?.body === m.body
            ? prevMap.get(m.id)?.translatedBody
            : undefined,
        }));
      });
      const seenTime = parseInt(localStorage.getItem("mpm.tablet.provider.lastSeen") || "0", 10);
      const proMsgs = msgs.filter((m: any) => m.sender === "pro");
      if (proMsgs.length > 0) {
        setProviderHasUnread(new Date(proMsgs[proMsgs.length - 1].createdAt).getTime() > seenTime);
      } else {
        setProviderHasUnread(false);
      }
    } catch {
      if (isCurrent()) setProviderError("Failed to load messages");
    } finally {
      if (isCurrent()) {
        setProviderLoading(false);
        providerInitialLoad.current = false;
      }
    }
  }, [user?.id]);

  const handleProviderSend = async () => {
    if (!hasProviderConnection) return;
    if (!providerInput.trim() || providerSending) return;
    setProviderSending(true);
    try {
      const res = await fetch(apiUrl("/api/client/tablet/message"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ body: providerInput.trim() }),
      });
      if (!res.ok) {
        if (res.status === 422) {
          const errData = await res.json().catch(() => ({}));
          setProviderError(errData.error || "Message blocked by content policy");
          return;
        }
        throw new Error("Failed to send");
      }
      const data = await res.json();
      setProviderMessages((prev) => [...prev, data.entry]);
      setProviderInput("");
    } catch {
      setProviderError("Failed to send message");
    } finally {
      setProviderSending(false);
    }
  };

  const handleProviderTranslate = async (entry: any) => {
    if (!hasProviderConnection || providerTranslatingId) return;
    const generation = translationGeneration.current;
    const isCurrentTranslation = () =>
      generation === translationGeneration.current;
    const cacheKey = JSON.stringify([entry.id, messageLocale, entry.body]);
    if (providerTranslationCache.current.has(cacheKey)) {
      setProviderMessages((prev) =>
        prev.map((n: any) =>
          n.id === entry.id && n.body === entry.body
            ? { ...n, translatedBody: n.translatedBody ? undefined : providerTranslationCache.current.get(cacheKey) }
            : n
        )
      );
      return;
    }
    setProviderTranslatingId(entry.id);
    setProviderTranslateError(null);
    try {
      const res = await fetch(apiUrl("/api/translate"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          content: { name: "Message", description: entry.body },
          targetLanguage: messageLocale, mode: "messaging",
        }),
      });
      if (!res.ok) throw new Error("Translation failed");
      const data = await res.json();
      if (!isCurrentTranslation()) return;
      const translated = data.translated?.description ?? data.description;
      if (typeof translated !== "string" || !translated.trim()) {
        throw new Error("Translation failed");
      }
      providerTranslationCache.current.set(cacheKey, translated);
      setProviderMessages((prev) =>
        prev.map((n: any) => n.id === entry.id && n.body === entry.body ? { ...n, translatedBody: translated } : n)
      );
    } catch {
      if (isCurrentTranslation()) setProviderTranslateError(studioT("translationFailed"));
    } finally {
      if (isCurrentTranslation()) setProviderTranslatingId(null);
    }
  };

  const handleProviderDelete = async (entry: any) => {
    if (!hasProviderConnection) return;
    try {
      const res = await fetch(apiUrl(`/api/client/tablet/entry/${entry.id}`), {
        method: "DELETE",
        headers: { ...getAuthHeaders() },
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to delete");
      setProviderMessages((prev) => prev.filter((m: any) => m.id !== entry.id));
    } catch {
      setProviderError("Failed to delete message");
    }
  };

  useEffect(() => {
    if (canUseClientInbox && !tabletOpen) {
      fetchClientTablet();
      const bgInterval = setInterval(fetchClientTablet, 30000);
      return () => clearInterval(bgInterval);
    }
  }, [canUseClientInbox, tabletOpen, fetchClientTablet]);

  useEffect(() => {
    if (!canUseClientInbox) return;
    // Message notifications arrive as /dashboard?open=messages.
    const fromNotification = new URLSearchParams(window.location.search).get("open") === "messages";
    if (fromNotification) window.history.replaceState(window.history.state, "", window.location.pathname);
    if (fromNotification || sessionStorage.getItem("mpm.openClientChat") === "1") {
      sessionStorage.removeItem("mpm.openClientChat");
      setTabletOpen(true);
    }
  }, [canUseClientInbox]);

  useEffect(() => {
    if (tabletOpen && canUseClientInbox) {
      tabletInitialLoad.current = true;
      tabletInitialScrollPendingRef.current = true;
      tabletPreviousMessageIdsRef.current = null;
      tabletScrollNearBottomRef.current = true;
      setTabletHasNewMessagesBelow(false);
      fetchClientTablet();
      const interval = setInterval(fetchClientTablet, 10000);
      if (!developmentClientMessagingEnabled) {
        localStorage.setItem("mpm.tablet.client.lastSeen", Date.now().toString());
        setTabletHasUnread(false);
      }
      return () => clearInterval(interval);
    }
  }, [tabletOpen, canUseClientInbox, fetchClientTablet]);

  useEffect(() => {
    if (!developmentClientMessagingEnabled || !user?.id) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== clientInboxReadKey(user.id)) return;
      tabletSeenRef.current = readClientInboxState(localStorage, user.id);
      setTabletHasUnread(hasUnreadClientMessages(tabletMessages, tabletSeenRef.current));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user?.id, tabletMessages]);

  useEffect(() => {
    if (!canUseClientInbox) {
      setTabletOpen(false);
      setTabletInput("");
      setTabletError(null);
    }
  }, [canUseClientInbox]);

  useEffect(() => {
    if (!tabletOpen) return;
    const ids = tabletMessages.map((message: any) => message.id);
    const decision = getStudioMessageScrollDecision({
      initialLoad: tabletInitialScrollPendingRef.current,
      wasNearBottom: tabletScrollNearBottomRef.current,
      previousMessageIds: tabletPreviousMessageIdsRef.current,
      messageIds: ids,
    });
    tabletPreviousMessageIdsRef.current = ids;
    if (decision.showNewMessageIndicator) {
      setTabletHasNewMessagesBelow(true);
    }
    if (decision.scrollToBottom && tabletScrollRef.current) {
      tabletScrollRef.current.scrollTop = tabletScrollRef.current.scrollHeight;
      tabletScrollNearBottomRef.current = true;
      setTabletHasNewMessagesBelow(false);
    }
    if (tabletInitialScrollPendingRef.current && ids.length > 0) {
      tabletInitialScrollPendingRef.current = false;
    }
    if (developmentClientMessagingEnabled && !tabletLoading && !tabletError &&
        tabletScrollNearBottomRef.current) {
      markTabletRead(tabletMessages);
    }
  }, [tabletMessages, tabletOpen, tabletLoading, tabletError, markTabletRead]);

  // Provider inbox polling effects
  useEffect(() => {
    if (showLegacyProfessionalMessaging && hasProviderConnection && !providerOpen) {
      fetchProviderTablet();
      const bg = setInterval(fetchProviderTablet, 30000);
      return () => clearInterval(bg);
    }
  }, [showLegacyProfessionalMessaging, hasProviderConnection, providerOpen, fetchProviderTablet]);

  useEffect(() => {
    if (providerOpen && showLegacyProfessionalMessaging && hasProviderConnection) {
      providerInitialLoad.current = true;
      providerInitialScrollPendingRef.current = true;
      providerPreviousMessageIdsRef.current = null;
      providerScrollNearBottomRef.current = true;
      setProviderHasNewMessagesBelow(false);
      fetchProviderTablet();
      const interval = setInterval(fetchProviderTablet, 10000);
      localStorage.setItem("mpm.tablet.provider.lastSeen", Date.now().toString());
      setProviderHasUnread(false);
      return () => clearInterval(interval);
    }
  }, [providerOpen, showLegacyProfessionalMessaging, hasProviderConnection, fetchProviderTablet]);

  useEffect(() => {
    if (!providerOpen) return;
    const ids = providerMessages.map((message: any) => message.id);
    const decision = getStudioMessageScrollDecision({
      initialLoad: providerInitialScrollPendingRef.current,
      wasNearBottom: providerScrollNearBottomRef.current,
      previousMessageIds: providerPreviousMessageIdsRef.current,
      messageIds: ids,
    });
    providerPreviousMessageIdsRef.current = ids;
    if (decision.showNewMessageIndicator) {
      setProviderHasNewMessagesBelow(true);
    }
    if (decision.scrollToBottom && providerScrollRef.current) {
      providerScrollRef.current.scrollTop = providerScrollRef.current.scrollHeight;
      providerScrollNearBottomRef.current = true;
      setProviderHasNewMessagesBelow(false);
    }
    if (providerInitialScrollPendingRef.current && ids.length > 0) {
      providerInitialScrollPendingRef.current = false;
    }
  }, [providerMessages, providerOpen]);

  useEffect(() => {
    document.title = t("Home | My Perfect Meals");
  }, [t]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });

    const coachMode = localStorage.getItem("coachMode");
    setIsGuidedMode(coachMode === "guided");
  }, []);

  // -------------------------------------------------------------------------
  // AUTO-OPEN COPILOT INTRO - Guided Mode Only
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!shouldAllowAutoOpen()) return;
    const triggerFlag = localStorage.getItem("trigger-copilot-intro");

    if (triggerFlag === "true") {
      // Open Copilot sheet - use minimal delay to preserve user gesture context
      // CopilotSheet will handle flag removal and intro playback
      setTimeout(() => {
        openCopilot(); // Open the Copilot sheet
      }, 100); // 100ms delay - short enough to preserve user gesture for audio autoplay
    }
  }, [openCopilot]);

  useEffect(() => {
    if (!user) return;
    if (hasPaidPlan(user)) return;
    if (user.isTester) return;
    const dismissKey = `mpm.dismiss.subscriptionModal.${user.id}`;
    if (localStorage.getItem(dismissKey) === "true") return;
    setShowSubscriptionModal(true);
  }, [user]);


  // Greeting priority: nickname > firstName > username-derived name > fallback
  const firstName =
    user?.nickname || user?.firstName || user?.name?.split(" ")[0] || "there";

  const features: FeatureCard[] = [
    {
      title: t("macroCalc"),
      description: t("macroCalcDesc"),
      icon: Calculator,
      route: "/macro-counter",
      size: "large",
      testId: "macro-calculator",
    },
    {
      title: t("myBiometrics"),
      description: t("myBiometricsDesc"),
      icon: Activity,
      route: "/my-biometrics",
      size: "large",
      testId: "biometrics",
    },
    {
      title: t("more:favoritesTitle", "Favorites"),
      description: t("savedMeals"),
      icon: Heart,
      route: "/saved-meals",
      size: "small",
      testId: "card-saved-meals",
    },
    {
      title: t("dailyJournal"),
      description: t("dailyJournalDesc"),
      icon: Lightbulb,
      route: "/get-inspiration",
      size: "small",
      testId: "card-inspiration",
    },
  ];

  const ESSENTIAL_ONLY_ROUTES: Record<string, string> = {
    "/saved-meals": "Saved Meals",
    "/shopping-list-v2": "Shopping List",
  };

  const handleCardClick = (route: string) => {
    const featureName = ESSENTIAL_ONLY_ROUTES[route];
    if (featureName && !hasActivePaidSubscription(user)) {
      requestUpgrade({ requiredTier: "essential", featureName });
      return;
    }
    setLocation(route);
  };

  // Handler for when food is found via barcode scanner
  const handleFoodFound = (foodData: any) => {
    console.log("Food found:", foodData);
    // Here you would typically process foodData:
    // 1. Save to draft (if applicable)
    // 2. Navigate to biometrics with the found food data
    // For now, let's just navigate to biometrics and close the scanner
    setLocation("/my-biometrics"); // Navigate to biometrics
    setShowScanner(false); // Close the scanner modal
  };

  const isPaid = hasActivePaidSubscription(user);

  const dashboardGlowConfigs: Record<string, { glowBg: string; border: string; hoverBorder: string; hoverShadow: string; cardBg: string; iconBg: string; iconColor: string }> = {
    "/macro-counter": {
      glowBg: "radial-gradient(120% 120% at 50% 0%, rgba(180,204,69,0.5), rgba(180,204,69,0.25), rgba(0,0,0,0))",
      border: "border-[#B4CC45]/30",
      hoverBorder: "hover:border-[#B4CC45]/60",
      hoverShadow: "hover:shadow-[0_0_30px_rgba(180,204,69,0.45)]",
      cardBg: "from-black via-[rgba(180,204,69,0.12)] to-black",
      iconBg: "from-[#B4CC45]/20 to-[#B4CC45]/10 border border-[#B4CC45]/30",
      iconColor: "text-[#B4CC45]",
    },
    "/my-biometrics": {
      glowBg: "radial-gradient(120% 120% at 50% 0%, rgba(6,182,212,0.5), rgba(6,182,212,0.25), rgba(0,0,0,0))",
      border: "border-cyan-500/30",
      hoverBorder: "hover:border-cyan-500/60",
      hoverShadow: "hover:shadow-[0_0_30px_rgba(6,182,212,0.45)]",
      cardBg: "from-black via-cyan-950/30 to-black",
      iconBg: "from-cyan-500/20 to-cyan-700/20 border border-cyan-500/30",
      iconColor: "text-cyan-400",
    },
    "/saved-meals": {
      glowBg: "radial-gradient(120% 120% at 50% 0%, rgba(244,63,94,0.5), rgba(244,63,94,0.25), rgba(0,0,0,0))",
      border: "border-rose-500/30",
      hoverBorder: "hover:border-rose-500/60",
      hoverShadow: "hover:shadow-[0_0_30px_rgba(244,63,94,0.45)]",
      cardBg: "from-black via-rose-950/30 to-black",
      iconBg: "from-rose-500/20 to-rose-700/20 border border-rose-500/30",
      iconColor: "text-rose-400",
    },
    "/get-inspiration": {
      glowBg: "radial-gradient(120% 120% at 50% 0%, rgba(245,158,11,0.5), rgba(245,158,11,0.25), rgba(0,0,0,0))",
      border: "border-amber-500/30",
      hoverBorder: "hover:border-amber-500/60",
      hoverShadow: "hover:shadow-[0_0_30px_rgba(245,158,11,0.45)]",
      cardBg: "from-black via-amber-950/30 to-black",
      iconBg: "from-amber-500/20 to-amber-700/20 border border-amber-500/30",
      iconColor: "text-amber-400",
    },
  };

  return (
    <motion.div
      initial={false}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
      className="min-h-full flex flex-col bg-black pb-safe-nav"
    >
      {!isDesktop && (
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div data-testid="dashboard-mobile-header" className="grid grid-cols-[1fr_auto_1fr] items-center px-2 min-[430px]:px-4 h-14">
            {/* LEFT: compact Quick Start */}
            <div className="justify-self-start">
              <QuickStartPopover compact />
            </div>
            {/* CENTER: MPM stays centered without competing controls */}
            <div className="justify-self-center min-w-0">
              <h1 className="text-md font-bold leading-none text-white whitespace-nowrap">{t("mpmLabel")}</h1>
            </div>
            {/* RIGHT: Bug report + Hub */}
            <div className="justify-self-end flex !flex-nowrap items-center gap-0 min-[430px]:gap-2 self-center">
              <BugReportButton />
              <ProfileSheet>
                <button
                  className="flex !flex-nowrap items-center justify-center gap-0.5 min-[375px]:gap-1 h-12 px-0 min-[375px]:px-1 py-1 whitespace-nowrap bg-black/50 backdrop-blur-sm border border-white/10 rounded-lg hover:bg-black/70 hover:border-orange-500/30 transition-all"
                  data-testid="button-my-hub"
                >
                  <span className="text-xs font-semibold text-orange-400">{t("hubLabel")}</span>
                  <span className="shrink-0 [&>div]:h-6 [&>div]:w-6 min-[375px]:[&>div]:h-8 min-[375px]:[&>div]:w-8">
                    <HubControlIcon size="sm" accountId={user?.id} />
                  </span>
                </button>
              </ProfileSheet>
            </div>
          </div>
        </div>
      )}

      <div
        className="max-w-6xl mx-auto px-4 pb-8 flex flex-col gap-4"
        style={{
          paddingTop: isDesktop
            ? "2rem"
            : "calc(env(safe-area-inset-top, 0px) + 6rem)",
        }}
      >
        <div className="flex flex-wrap items-center justify-end gap-2">
          <WalkthroughPageButton />
          <span><HowThisWorksLink featureKey="dashboard" labelKey="tutorialControl.howItWorks" /></span>
        </div>
        <PatternAlertBanner />
        <TipsBanner />
        <TrialStatusCard />

        <WhatsNewCard />

        <div className="mb-4">
           <div className="relative h-52 sm:h-64 rounded-xl overflow-hidden">
            <img
              src="/images/dashboard-chef-community-hero-1024.webp"
              srcSet="/images/dashboard-chef-community-hero-512.webp 512w, /images/dashboard-chef-community-hero-768.webp 768w, /images/dashboard-chef-community-hero-1024.webp 1024w"
              sizes="(min-width: 1152px) 1120px, calc(100vw - 32px)"
              width={1024}
              height={1024}
              alt={t("heroAlt")}
              loading="eager"
              {...{ fetchpriority: "high" }}
              className="w-full h-full object-cover object-[center_bottom] sm:object-[center_63%]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-black/10 to-transparent" />
            <div className="absolute bottom-3 left-4 right-4">
              <div className="w-fit rounded-xl bg-black/25 px-3 py-1.5 shadow-lg">
                <h2 className="mb-0 text-base font-bold leading-tight text-white drop-shadow-sm">
                  {t("greeting", { name: firstName })}
                </h2>
                <p className="mb-1 text-sm leading-tight text-white drop-shadow-sm">
                  {t("coachLearning")}
                </p>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-400/60 bg-orange-500/30 px-2.5 py-0.5 text-xs font-medium text-orange-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse" />
                  {t("behaviorBadge")}
                </span>
              </div>
            </div>
          </div>
        </div>

        <ChefStudioEntry />

         <GettingStartedCard />
         <NutritionPersonalizationSummaryCard />

        {COACHES_CORNER_ENABLED && <div data-walkthrough-target="ask-chef"><CoachCornerCard /></div>}

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12, duration: 0.5 }}
          className="mb-4 space-y-3"
        >
          {showLegacyProfessionalMessaging ? (
            <>
              {/* Card 1: Client Messages inbox */}
              <div className="relative" data-walkthrough-target="messages">
                <div className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: "radial-gradient(120% 120% at 50% 0%, rgba(20,184,166,0.5), rgba(20,184,166,0.25), rgba(0,0,0,0))" }} />
              <Card
                className={`relative cursor-pointer active:scale-[0.98] bg-black/30 backdrop-blur-lg transition-all duration-300 rounded-xl shadow-md ${proUnreadCount > 0 ? "border-2 border-orange-400 shadow-[0_0_0_3px_rgba(249,115,22,0.25),0_0_28px_rgba(249,115,22,0.8)]" : "border border-teal-500/30"}`}
                onClick={() => setShowWorkspaceChooser(true)}
              >
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-lg ${proUnreadCount > 0 ? "bg-orange-500/20" : "bg-teal-500/20"}`}>
                      <MessageSquare className={`h-5 w-5 ${proUnreadCount > 0 ? "text-orange-400" : "text-teal-400"}`} />
                    </div>
                    <div className="flex-1">
                      <h3 className="text-sm font-semibold text-white">{t("clientMessages")}</h3>
                      <p className={`text-xs ${proUnreadCount > 0 ? "text-orange-400 font-medium" : "text-white"}`}>
                        {proUnreadCount > 0
                          ? t("newClientMsg", { n: proUnreadCount })
                          : t("noClientMsg")}
                      </p>
                    </div>
                    {proUnreadCount > 0 && (
                      <span className="text-[10px] font-bold text-white bg-orange-500 rounded-full px-2 py-0.5 min-w-[1.4rem] text-center">
                        {proUnreadCount}
                      </span>
                    )}
                    <ChevronDown className={`h-4 w-4 ${proUnreadCount > 0 ? "text-orange-400/60" : "text-white/30"}`} />
                  </div>
                </CardContent>
              </Card>
              </div>

              {/* Card 2: Provider Messages inbox — only for coaches who are also under a provider */}
              {hasProviderConnection && (
                <div className="relative">
                  <div className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: "radial-gradient(120% 120% at 50% 0%, rgba(59,130,246,0.5), rgba(59,130,246,0.25), rgba(0,0,0,0))" }} />
                <Card
                  className={`relative cursor-pointer active:scale-[0.98] bg-black/30 backdrop-blur-lg transition-all duration-300 rounded-xl shadow-md ${providerHasUnread ? "border-2 border-orange-400 shadow-[0_0_0_3px_rgba(249,115,22,0.25),0_0_28px_rgba(249,115,22,0.8)]" : "border border-blue-500/30"}`}
                  onClick={() => setProviderOpen(!providerOpen)}
                >
                  <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg ${providerHasUnread ? "bg-orange-500/20" : "bg-blue-500/20"}`}>
                        <MessageSquare className={`h-5 w-5 ${providerHasUnread ? "text-orange-400" : "text-blue-400"}`} />
                      </div>
                      <div className="flex-1">
                        <h3 className="text-sm font-semibold text-white">{t("providerMessages")}</h3>
                        <p className={`text-xs ${providerHasUnread ? "text-orange-400 font-medium" : "text-white"}`}>
                          {providerHasUnread ? t("newProviderMsg") : t("providerMsg")}
                        </p>
                      </div>
                      {providerHasUnread && (
                        <span className="text-[10px] font-bold text-white bg-orange-500 rounded-full px-2 py-0.5 uppercase tracking-wide">{t("newBadge")}</span>
                      )}
                      {providerOpen ? (
                        <ChevronUp className="h-4 w-4 text-white/40" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-white/40" />
                      )}
                    </div>
                  </CardContent>
                </Card>
                </div>
              )}
            </>
          ) : canUseClientInbox ? (
            <div className="relative">
              <div className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: "radial-gradient(120% 120% at 50% 0%, rgba(180,154,82,0.5), rgba(180,154,82,0.25), rgba(0,0,0,0))" }} />
            <Card
              data-testid="client-messages-entry" data-walkthrough-target="messages"
              className={`relative cursor-pointer active:scale-[0.98] bg-black/30 backdrop-blur-lg transition-all duration-300 rounded-xl shadow-md ${tabletHasUnread ? "border-2 border-orange-400 shadow-[0_0_0_3px_rgba(249,115,22,0.25),0_0_28px_rgba(249,115,22,0.8)]" : "border border-[#B49A52]/30"}`}
              onClick={() => setTabletOpen(!tabletOpen)}
            >
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${tabletHasUnread ? "bg-orange-500/20" : "bg-[#B49A52]/20"}`}>
                    <MessageSquare className={`h-5 w-5 ${tabletHasUnread ? "text-orange-400" : "text-[#B49A52]"}`} />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-sm font-semibold text-white">
                      {developmentClientMessagingEnabled ? t("Messages") : t("myMessages")}
                    </h3>
                    <p className={`text-xs ${tabletHasUnread ? "text-orange-400 font-medium" : "text-white/70"}`}>
                      {tabletHasUnread ? t("newCoachMsg") : t("viewCoach")}
                    </p>
                  </div>
                  {tabletHasUnread && (
                    <span className="text-[10px] font-bold text-white bg-orange-500 rounded-full px-2 py-0.5 uppercase tracking-wide">{t("newBadge")}</span>
                  )}
                  {tabletOpen ? (
                    <ChevronUp className="h-4 w-4 text-white/40" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-white/40" />
                  )}
                </div>
              </CardContent>
            </Card>
            </div>
          ) : (
            <div className="relative">
              <div className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: "radial-gradient(120% 120% at 50% 0%, rgba(249,115,22,0.3), rgba(249,115,22,0.1), rgba(0,0,0,0))" }} />
            <Card
              className="relative cursor-pointer active:scale-[0.98] bg-black/30 backdrop-blur-lg border border-white/10 transition-all duration-300 rounded-xl shadow-md opacity-70"
              onClick={() => setLocation("/pricing")}
            >
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-white/10 relative">
                    <MessageSquare className="h-5 w-5 text-white/40" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-sm font-semibold text-white/70 flex items-center gap-1.5">
                      {t("procareMessages")}
                      <Lock className="h-3.5 w-3.5 text-orange-400" />
                    </h3>
                    <p className="text-xs text-white/50">
                      {t("chatDirectDesc")}
                    </p>
                  </div>
                  <ChevronDown className="h-4 w-4 text-white/20" />
                </div>
              </CardContent>
            </Card>
            </div>
          )}

          {tabletOpen && (
            <div data-testid="client-messages-inbox" className="bg-black/30 backdrop-blur-lg border border-purple-500/20 rounded-xl p-4 space-y-3">
              {tabletLoading && (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="w-4 h-4 animate-spin text-white/40" />
                </div>
              )}
              {tabletTranslateError && (
                <p role="alert" className="text-sm text-red-400">{tabletTranslateError}</p>
              )}
              {tabletError && (
                <p className="text-sm text-red-400">{tabletError}</p>
              )}
              {developmentClientMessagingEnabled && tabletPlaybackError && (
                <p role="alert" className="text-sm text-red-400">{tabletPlaybackError}. You can retry playback below.</p>
              )}
              {developmentClientMessagingEnabled && tabletSendError && (
                <div role="alert" data-testid="client-message-send-error" className="rounded-md border border-red-400/40 bg-red-500/10 p-3 space-y-2">
                  <p className="text-sm text-red-300">{tabletSendError.message}</p>
                  {tabletSendError.retry && (
                    <Button
                      size="sm"
                      disabled={tabletSending || tabletVoiceSending || !!tabletError ||
                        (tabletSendError.retry === "text" ? !tabletInput.trim() : !tabletAudioBlob)}
                      onClick={() => tabletSendError.retry === "voice" ? sendTabletVoice() : handleTabletSend()}
                    >
                      {t("Retry")} {tabletSendError.retry === "voice" ? "voice message" : "message"}
                    </Button>
                  )}
                </div>
              )}
              {!tabletLoading && !tabletError && (
                <>
                  <div
                    ref={tabletScrollRef}
                    onScroll={(event) => {
                      const nearBottom = isStudioMessageListNearBottom(event.currentTarget);
                      tabletScrollNearBottomRef.current = nearBottom;
                      if (nearBottom) {
                        setTabletHasNewMessagesBelow(false);
                        if (developmentClientMessagingEnabled) markTabletRead(tabletMessages);
                      }
                    }}
                    className="max-h-64 overflow-y-auto space-y-2"
                  >
                    {tabletHasNewMessagesBelow && (
                      <button
                        type="button"
                        onClick={() => {
                          if (tabletScrollRef.current) {
                            tabletScrollRef.current.scrollTop = tabletScrollRef.current.scrollHeight;
                          }
                          tabletScrollNearBottomRef.current = true;
                          setTabletHasNewMessagesBelow(false);
                            if (developmentClientMessagingEnabled) markTabletRead(tabletMessages);
                        }}
                        className="sticky top-1 z-10 mx-auto block rounded-full bg-orange-500 px-2.5 py-1 text-[10px] font-semibold text-white shadow"
                      >
                        {t("New messages")}
                      </button>
                    )}
                    {tabletMessages.length === 0 && (
                      <p className="text-xs text-white/30 py-2">
                        {t("noMessages")}
                      </p>
                    )}
                    {tabletMessages.map((entry: any) => (
                      <div
                        key={entry.id}
                        className={`rounded-md p-2.5 border ${
                          entry.sender === "client"
                            ? "bg-blue-500/10 border-blue-500/20 ml-6"
                            : "bg-white/5 border-white/5 mr-6"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[10px] text-white/40">
                            {entry.sender === "client" ? t("you") : t("coach")}{" "}
                            &middot;{" "}
                            {new Date(entry.createdAt).toLocaleDateString(
                              messageLocale,
                              { month: "short", day: "numeric" },
                            )}{" "}
                            {new Date(entry.createdAt).toLocaleTimeString(
                              messageLocale,
                              { hour: "numeric", minute: "2-digit" },
                            )}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTabletTranslate(entry);
                              }}
                              disabled={tabletTranslatingId === entry.id}
                              className="text-blue-400 p-0.5"
                              title={t("translate")}
                            >
                              {tabletTranslatingId === entry.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Globe className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTabletDelete(entry);
                              }}
                              className="text-red-500 p-0.5"
                              title={entry.contentType === "video" ? studioT("deleteForMe") : t("delete")}
                              aria-label={entry.contentType === "video" ? studioT("deleteVideoFromHistory") : t("delete")}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {entry.contentType === "video" ? (
                          <div className="space-y-2">
                            {entry.videoMediaState === "expired" || entry.videoMediaState === "deleted" ? (
                              <p className="text-xs text-white/45 italic">
                                {entry.videoMediaState === "deleted"
                                   ? studioT("videoDeleted")
                                  : studioT("videoExpired")}
                              </p>
                            ) : entry.videoMediaState === "transcription_failed" ? (
                              <p className="text-xs text-white/45 italic">
                                {studioT("videoVerificationFailed")}
                              </p>
                            ) : entry.videoMediaState === "moderation_failed" ? (
                              <p className="text-xs text-white/45 italic">
                                {studioT("videoModerationFailed")}
                              </p>
                            ) : entry.videoMediaState === "deletion_failed" ? (
                              <p className="text-xs text-white/45 italic">
                                {studioT("videoCleanupPending")}
                              </p>
                            ) : !["ready", "expiration_pending"].includes(entry.videoMediaState) ? (
                              <p className="text-xs text-white/45 italic">
                                {studioT("videoVerificationPending")}
                              </p>
                            ) : tabletOpenVideoId === entry.id && tabletVideoUrls[entry.id] ? (
                              <video
                                src={tabletVideoUrls[entry.id]}
                                controls
                                playsInline
                                onError={() => {
                                  if (developmentClientMessagingEnabled) {
                                    setTabletPlaybackError(studioT("browserVideoPlaybackFailed"));
                                    setTabletOpenVideoId(null);
                                  }
                                }}
                                className="w-full rounded-md bg-black max-h-56"
                                onTimeUpdate={(event) => reportTabletVideoProgress(entry, event.currentTarget)}
                                onEnded={(event) => reportTabletVideoProgress(entry, event.currentTarget)}
                              />
                            ) : (
                              <button
                                onClick={() => loadTabletVideo(entry)}
                                className="flex items-center gap-2 rounded-md bg-violet-600 hover:bg-violet-500 px-3 py-2 text-xs font-medium text-white"
                              >
                                <Play className="w-3.5 h-3.5" />
                                {t("Watch video")}
                              </button>
                            )}
                            <div className="flex items-center gap-1.5">
                              <Video className="w-3 h-3 text-violet-300" />
                              <span className="text-[11px] text-violet-200 font-medium">
                                {t("Video message")}{entry.videoDurationSec ? ` · ${Math.floor(entry.videoDurationSec / 60)}:${String(entry.videoDurationSec % 60).padStart(2, "0")}` : ""}
                              </span>
                            </div>
                            <p className="text-[10px] text-white/45 leading-snug">
                              {studioT("clientVideoRetention")}
                            </p>
                            {entry.videoTranscriptStatus === "completed" && entry.transcript && (
                              <p className="text-xs text-white/75 leading-relaxed italic border-l-2 border-violet-400/40 pl-2">
                                {entry.transcript}
                              </p>
                            )}
                            {entry.videoTranscriptStatus === "failed" && (
                              <p className="text-[10px] text-white/35 italic">{t("Video transcript unavailable.")}</p>
                            )}
                            {entry.videoMediaState === "expiration_pending" && entry.videoExpiresAt && (
                              <p className="text-[10px] text-amber-300">{studioT("availableUntil", { date: new Date(entry.videoExpiresAt).toLocaleString(messageLocale) })}</p>
                            )}
                          </div>
                        ) : entry.contentType === "voice" ? (
                          <div className="space-y-2">
                            {/* Play button row */}
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleTabletPlay(entry)}
                                className={`flex items-center justify-center w-8 h-8 rounded-full shrink-0 ${
                                  tabletPlayingId === entry.id
                                    ? "bg-orange-500 text-white"
                                    : "bg-white/10 text-white/70"
                                }`}
                              >
                                {tabletPlayingId === entry.id ? (
                                  <Pause className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 ml-0.5" />
                                )}
                              </button>
                              <div className="flex items-center gap-1.5">
                                <Mic className="w-3 h-3 text-orange-400" />
                                <span className="text-[11px] text-orange-300 font-medium">
                                  {t("voiceNote")}
                                  {entry.audioDurationSec
                                    ? ` · ${Math.floor(entry.audioDurationSec / 60)}:${String(entry.audioDurationSec % 60).padStart(2, "0")}`
                                    : ""}
                                </span>
                              </div>
                            </div>
                            {/* Transcript */}
                            {entry.transcriptStatus === "completed" && entry.transcript ? (
                              <p className="text-xs text-white/75 leading-relaxed italic border-l-2 border-orange-500/40 pl-2">
                                {entry.translatedBody || entry.transcript}
                              </p>
                            ) : entry.transcriptStatus === "failed" ? (
                              <p className="text-[10px] text-white/35 italic">{t("transcriptUnavailable")}</p>
                            ) : (
                              <p className="text-[10px] text-white/35 italic">{t("transcribing")}</p>
                            )}
                          </div>
                        ) : (
                          <>
                            <p className="text-xs text-white/80 leading-relaxed whitespace-pre-wrap">
                              {entry.translatedBody || entry.body}
                            </p>
                            {entry.translatedBody && (
                              <p className="text-[10px] text-white/30 mt-1 italic">
                                {t("original", { text: entry.body })}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  {tabletVideoMode ? (
                    <StudioVideoMessageComposer
                      key={user?.id}
                      recipientName="your coach"
                      uploadPath="/api/client/tablet/video-message"
                      getSendErrorMessage={developmentClientMessagingEnabled ? clientMessageSendError : undefined}
                      onSent={(entry) => {
                        if (isCurrentTabletAccount(user?.id)) setTabletMessages((previous) => [...previous, entry]);
                      }}
                      onCancel={() => setTabletVideoMode(false)}
                    />
                  ) : tabletRecording ? (
                    <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 rounded-md px-3 py-2">
                      <Mic className="w-4 h-4 text-red-400 animate-pulse shrink-0" />
                      <span className="text-sm text-red-300 flex-1">
                        {t("recording")} {Math.floor(tabletRecordingSec / 60)}:{String(tabletRecordingSec % 60).padStart(2, "0")}
                      </span>
                      <button
                        onClick={stopTabletRecording}
                        className="flex items-center justify-center w-8 h-8 rounded-full bg-red-500 text-white shrink-0"
                        title={t("stopRecording")}
                      >
                        <Square className="w-3.5 h-3.5 fill-white" />
                      </button>
                    </div>
                  ) : tabletAudioBlob ? (
                    <div className="flex items-center gap-2 bg-orange-500/10 border border-orange-500/30 rounded-md px-3 py-2">
                      <Mic className="w-4 h-4 text-orange-400 shrink-0" />
                      <span className="text-sm text-orange-300 flex-1">
                        {t("voiceReady")} · {Math.floor(tabletRecordingSec / 60)}:{String(tabletRecordingSec % 60).padStart(2, "0")}
                      </span>
                      <button
                        onClick={discardTabletVoice}
                        className="text-white/40 px-1 text-xs shrink-0"
                        title={t("discard")}
                      >
                        ✕
                      </button>
                      <Button
                        size="sm"
                        disabled={tabletVoiceSending}
                        onClick={sendTabletVoice}
                        aria-label={developmentClientMessagingEnabled ? studioT("sendVoiceMessage") : undefined}
                        className="bg-orange-600 px-3 shrink-0"
                      >
                        {tabletVoiceSending ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <textarea
                        value={tabletInput}
                        onChange={(e) => setTabletInput(e.target.value)}
                        placeholder={t("replyCoach")}
                        className="flex-1 bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-white placeholder:text-white/30 resize-none focus:outline-none focus:border-orange-500/50"
                        rows={2}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleTabletSend();
                          }
                        }}
                      />
                      <div className="flex flex-col gap-1.5 self-end">
                        <Button
                          size="sm"
                          disabled={!tabletInput.trim() || tabletSending}
                          onClick={handleTabletSend}
                          className="bg-purple-600 hover:bg-purple-700 px-3"
                          title={t("Send message")}
                          aria-label={t("Send message")}
                        >
                          {tabletSending ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                        </Button>
                        <button
                          onClick={startTabletRecording}
                          className="flex items-center justify-center p-1.5 rounded-md bg-orange-600 border border-orange-400 text-white hover:bg-orange-700"
                          title={t("sendVoice")}
                          aria-label={t("sendVoice")}
                        >
                          <Mic className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setTabletVideoMode(true)}
                          className="flex items-center justify-center p-1.5 rounded-md bg-red-600 border border-red-400 text-white hover:bg-red-700 shadow-sm shadow-red-950/40"
                          title={t("Video message")}
                          aria-label={t("Video message")}
                        >
                          <Video className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Provider inbox panel — fully independent from client tablet */}
          {providerOpen && showLegacyProfessionalMessaging && hasProviderConnection && (
            <div className="bg-black/30 backdrop-blur-lg border border-blue-500/20 rounded-xl p-4 space-y-3">
              {providerLoading && (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="w-4 h-4 animate-spin text-white/40" />
                </div>
              )}
              {providerTranslateError && (
                <p role="alert" className="text-sm text-red-400">{providerTranslateError}</p>
              )}
              {providerError && (
                <p className="text-sm text-red-400">{providerError}</p>
              )}
              {!providerLoading && !providerError && (
                <>
                  <div
                    ref={providerScrollRef}
                    onScroll={(event) => {
                      const nearBottom = isStudioMessageListNearBottom(event.currentTarget);
                      providerScrollNearBottomRef.current = nearBottom;
                      if (nearBottom) setProviderHasNewMessagesBelow(false);
                    }}
                    className="max-h-64 overflow-y-auto space-y-2"
                  >
                    {providerHasNewMessagesBelow && (
                      <button
                        type="button"
                        onClick={() => {
                          if (providerScrollRef.current) {
                            providerScrollRef.current.scrollTop = providerScrollRef.current.scrollHeight;
                          }
                          providerScrollNearBottomRef.current = true;
                          setProviderHasNewMessagesBelow(false);
                        }}
                        className="sticky top-1 z-10 mx-auto block rounded-full bg-orange-500 px-2.5 py-1 text-[10px] font-semibold text-white shadow"
                      >
                        {t("New messages")}
                      </button>
                    )}
                    {providerMessages.length === 0 && (
                      <p className="text-xs text-white/30 py-2">{t("noMessages")}</p>
                    )}
                    {providerMessages.map((entry: any) => (
                      <div
                        key={entry.id}
                        className={`rounded-md p-2.5 border ${
                          entry.sender === "client"
                            ? "bg-blue-500/10 border-blue-500/20 ml-6"
                            : "bg-white/5 border-white/5 mr-6"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[10px] text-white/40">
                            {entry.sender === "client" ? t("you") : t("provider")}{" "}
                            &middot;{" "}
                            {new Date(entry.createdAt).toLocaleDateString(messageLocale, { month: "short", day: "numeric" })}{" "}
                            {new Date(entry.createdAt).toLocaleTimeString(messageLocale, { hour: "numeric", minute: "2-digit" })}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={(e) => { e.stopPropagation(); handleProviderTranslate(entry); }}
                              disabled={providerTranslatingId === entry.id}
                              className="text-blue-400 p-0.5"
                              title={t("translate")}
                            >
                              {providerTranslatingId === entry.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Globe className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleProviderDelete(entry); }}
                              className="text-red-500 p-0.5"
                              title={t("delete")}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-white/80 leading-relaxed whitespace-pre-wrap">
                          {entry.translatedBody || entry.body}
                        </p>
                        {entry.translatedBody && (
                          <p className="text-[10px] text-white/30 mt-1 italic">{t("original", { text: entry.body })}</p>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <textarea
                      value={providerInput}
                      onChange={(e) => setProviderInput(e.target.value)}
                      placeholder={t("replyProvider")}
                      className="flex-1 bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-white placeholder:text-white/30 resize-none focus:outline-none focus:border-blue-500/50"
                      rows={2}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleProviderSend();
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      disabled={!providerInput.trim() || providerSending}
                      onClick={handleProviderSend}
                      className="bg-blue-600 hover:bg-blue-700 px-3 self-end"
                    >
                      {providerSending ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.5 }}
            className="mb-4"
        >
          <div data-walkthrough-target="daily-summary"><ComplianceCard userId={user?.id} /></div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, duration: 0.5 }}
           className="mb-4"
        >
             <Card onClick={() => setLocation("/foods-i-enjoy")} className="group relative cursor-pointer overflow-hidden rounded-xl border border-violet-400/40 bg-gradient-to-r from-black via-violet-800/65 to-black backdrop-blur-lg transition-all hover:border-violet-300/70 hover:shadow-[0_0_28px_rgba(139,92,246,0.22)]" style={{ backgroundColor: "transparent" }} data-testid="card-foods-i-enjoy" data-walkthrough-target="my-perfect-menu">
                <div
                  aria-label={t("New")}
                  className="pointer-events-none absolute right-3 top-3 z-10 -rotate-6 rounded-sm border-2 border-red-600 bg-white px-3 py-1 text-sm font-black uppercase tracking-[0.16em] text-red-600 shadow-[3px_3px_0_rgba(220,38,38,0.9)]"
                >
                  {t("New")}
                </div>
                {effectiveMenuBuilder?.builder?.displayName && (
                  <div className="absolute bottom-3 right-3 max-w-[58%] rounded-full border border-emerald-300 bg-emerald-600 px-2.5 py-1 text-right text-[10px] font-extrabold leading-tight tracking-wide text-white shadow-md shadow-emerald-500/25 sm:max-w-none sm:px-3.5 sm:py-1.5 sm:text-xs">
                    {effectiveMenuBuilder.builder.displayName}
                  </div>
                )}
               <CardContent className="p-5 pb-16 pr-20 sm:pb-14">
                 <div className="flex items-center gap-4">
                   <div className="rounded-xl border border-violet-300/40 bg-violet-400/20 p-3"><Heart className="h-6 w-6 text-violet-200" /></div>
                   <div className="min-w-0 flex-1">
                     <h2 className="text-base font-semibold text-white">{t("My Perfect Menu")}</h2>
                     <p className="mt-1 text-xs font-semibold text-violet-200">{t("Essential and above")}</p>
                     <p className="mt-1 text-sm font-semibold text-violet-100">{t("Need help building your meal plan?")}</p>
                     <p className="mt-1 text-xs leading-relaxed text-white/55">{t("Not sure what you want to eat? Get 3 personalized ideas for breakfast, lunch, dinner, or a snack. Choose what sounds good, and we’ll help you turn it into a meal and add it to your plan.")}</p>
                     <span className="mt-3 inline-flex text-xs font-bold text-violet-200 transition-transform group-hover:translate-x-0.5">{t("See My Menu")} <ChevronRight className="ml-1 h-3.5 w-3.5" /></span>
                   </div>
                 </div>
               </CardContent>
           </Card>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.5 }}
          className="mb-4"
        >
          <div data-walkthrough-target="hydration"><HydrationDashboardCard /></div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.5 }}
            className="mb-4"
        >
           <div className="relative">
            <div className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: "radial-gradient(120% 120% at 50% 0%, rgba(16,185,129,0.5), rgba(16,185,129,0.25), rgba(0,0,0,0))" }} />
            <Card
              className="relative cursor-pointer transition-all duration-300 hover:scale-[1.02] hover:shadow-[0_0_30px_rgba(16,185,129,0.45)] active:scale-95 bg-gradient-to-r from-black via-emerald-950/30 to-black backdrop-blur-lg border border-emerald-500/30 hover:border-emerald-500/60 rounded-xl group"
              style={{ backgroundColor: "transparent" }}
              onClick={() => setLocation("/shopping-list-v2")}
              data-testid="card-shopping-list" data-walkthrough-target="shopping-list"
            >
              <CardHeader className="pb-3">
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-lg bg-gradient-to-br from-emerald-500/20 to-emerald-700/20 border border-emerald-500/30 group-hover:from-emerald-500/30 group-hover:to-emerald-700/30 transition-all">
                    <ShoppingCart className="h-6 w-6 text-emerald-400" />
                  </div>
                  <div className="flex-1">
                    <CardTitle className="text-white text-base">
                      {" "}
                      {t("shoppingCard")}
                    </CardTitle>
                    <CardDescription className="text-white/70 text-xs mt-1">
                      {t("shoppingDesc")}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
            </Card>
          </div>
        </motion.div>

        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35, duration: 0.5 }}
            className="hidden mb-4"
            aria-hidden="true"
          >
            <div className="relative">
              <div className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: "radial-gradient(120% 120% at 50% 0%, rgba(245,158,11,0.5), rgba(245,158,11,0.25), rgba(0,0,0,0))" }} />
              <Card
                className="relative cursor-pointer transition-all duration-300 hover:scale-[1.02] hover:shadow-[0_0_30px_rgba(245,158,11,0.45)] active:scale-95 bg-gradient-to-r from-black via-amber-950/30 to-black backdrop-blur-lg border border-amber-500/30 hover:border-amber-500/60 rounded-xl group"
                style={{ backgroundColor: "transparent" }}
                onClick={handlePhotoLog}
                data-testid="card-photo-log"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-3">
                    <div className="p-3 rounded-lg bg-gradient-to-br from-amber-500/20 to-amber-700/20 border border-amber-500/30 group-hover:from-amber-500/30 group-hover:to-amber-700/30 transition-all">
                      <Camera className="h-6 w-6 text-amber-400" />
                    </div>
                    <div className="flex-1">
                      <CardTitle className="text-white text-lg">
                        {t("macroScanCard")}
                      </CardTitle>
                      <CardDescription className="text-white/70 text-sm mt-1">
                        {t("macroScanDesc")}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
              </Card>
            </div>
          </motion.div>

        {/* Recipe Maker */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.5 }}
          className="mb-4"
        >
          <div className="relative">
            <div className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70" style={{ background: "radial-gradient(120% 120% at 50% 0%, rgba(203,213,225,0.5), rgba(203,213,225,0.25), rgba(0,0,0,0))" }} />
            <Card
              onClick={() => {
                if (!hasActivePaidSubscription(user)) {
                  requestUpgrade({ requiredTier: "essential", featureName: "Recipe Maker" });
                  return;
                }
                setShowInspirationModal(true);
              }}
              className="relative cursor-pointer transition-all duration-300 hover:scale-[1.01] hover:shadow-[0_0_30px_rgba(203,213,225,0.45)] active:scale-95 bg-gradient-to-r from-black via-[rgba(203,213,225,0.12)] to-black backdrop-blur-lg border border-[#CBD5E1]/30 hover:border-[#CBD5E1]/60 rounded-xl group"
              style={{ backgroundColor: "transparent" }}
              data-testid="card-recipe-scan" data-walkthrough-target="recipe-maker"
            >
              <CardContent className="p-5">
                <div className="flex items-center gap-4">
                  <div className="p-3 rounded-lg bg-gradient-to-br from-[#CBD5E1]/20 to-[#CBD5E1]/10 border border-[#CBD5E1]/30 group-hover:from-[#CBD5E1]/30 group-hover:to-[#CBD5E1]/20 transition-all">
                    <Camera className="h-6 w-6 text-[#CBD5E1]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-semibold text-white">{t("recipeScanCard")}</h3>
                    <p className="text-xs text-white/60">{t("recipeScanDesc")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </motion.div>

        {/* Last Recipe Maker card */}
        {lastRecipeScan && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="mb-4"
          >
            <div className="rounded-xl bg-black/30 backdrop-blur-lg border border-orange-500/30 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="p-2 rounded-lg bg-orange-500/15 border border-orange-500/25 shrink-0">
                    <Camera className="h-4 w-4 text-orange-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-orange-400 font-medium uppercase tracking-wide mb-0.5">{t("lastRecipeScan")}</p>
                    <p className="text-white font-semibold text-sm truncate">
                      {lastRecipeScan.mealData?.title || lastRecipeScan.mealData?.name || t("scannedRecipe")}
                    </p>
                    {(lastRecipeScan.mealData?.nutrition?.calories != null) && (
                      <p className="text-white/50 text-xs mt-0.5">
                        {lastRecipeScan.mealData.nutrition.calories} {t("calUnit")}
                        {lastRecipeScan.mealData.nutrition?.protein != null && ` · ${t("proteinUnit", { g: lastRecipeScan.mealData.nutrition.protein })}`}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={() => {
                      if (!hasActivePaidSubscription(user)) {
                        requestUpgrade({ requiredTier: "essential", featureName: "Recipe Maker" });
                        return;
                      }
                      setShowInspirationModal(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-orange-600 text-white text-xs font-semibold active:scale-95 transition-all"
                  >
                    {t("view")}
                  </button>
                  <button
                    onClick={() => {
                      try { localStorage.removeItem("mpm.recipe.lastScan"); } catch {}
                      setLastRecipeScan(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/8 border border-white/10 text-white/60 text-xs font-semibold active:scale-95 transition-all"
                  >
                    {t("clear")}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            const isMacroCalculator = feature.testId === "macro-calculator";
            const shouldFlash = isGuidedMode && isMacroCalculator;
            const glow = dashboardGlowConfigs[feature.route] ?? dashboardGlowConfigs["/macro-counter"];
            return (
              <motion.div
                key={feature.testId}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 + index * 0.1, duration: 0.5 }}
                className="md:col-span-1 relative"
              >
                <div
                  className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-70"
                  style={{ background: glow.glowBg }}
                />
                <Card
                  onClick={() => handleCardClick(feature.route)}
                  className={`relative cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-95 bg-gradient-to-r ${glow.cardBg} backdrop-blur-lg border ${glow.border} ${glow.hoverBorder} ${glow.hoverShadow} rounded-xl group ${shouldFlash ? "flash-border" : ""}`}
                  style={{ backgroundColor: "transparent" }}
                  data-testid={feature.testId} data-walkthrough-target={feature.testId}
                >
                  <CardContent className="p-6">
                    <div className="flex items-center gap-4">
                      <div className={`p-3 rounded-lg bg-gradient-to-br ${glow.iconBg} transition-all`}>
                        <Icon
                          className={`h-6 w-6 ${glow.iconColor}`}
                          fill={feature.route === "/saved-meals" ? "currentColor" : "none"}
                        />
                      </div>
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          {feature.title}
                        </h3>
                        <p className="text-xs text-white/70">
                          {feature.description}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.5 }}
          className="mb-4"
        >
          <MedicalSourcesInfo
            trigger={
              <Card data-walkthrough-target="medical-sources"
                className="cursor-pointer rounded-xl border border-blue-400/40 bg-gradient-to-r from-black via-blue-800/70 to-black backdrop-blur-lg transition-all hover:border-blue-300/70"
                style={{ backgroundColor: "transparent" }}
                data-testid="card-medical-safety"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg border border-blue-300/40 bg-blue-500/20 p-3"><Activity className="h-6 w-6 text-blue-200" /></div>
                    <div><CardTitle className="text-base text-white">{t("sourcesTitle")}</CardTitle><CardDescription className="mt-1 text-xs text-white/70">{t("sourcesOrgs")}</CardDescription></div>
                  </div>
                </CardHeader>
              </Card>
            }
          />
        </motion.div>



      </div>

      <MacroScanModal
        open={showMacroModal}
        onOpenChange={setShowMacroModal}
        onSuccess={(result) => {
          setShowMacroModal(false);
          setLocation(
            `/my-biometrics?from=photo&p=${result.protein}&c=${result.carbs}&f=${result.fat}&k=${result.calories}`
          );
        }}
      />

      <InspirationCaptureModal
        open={showInspirationModal}
        onOpenChange={(v) => {
          setShowInspirationModal(v);
          if (!v) {
            try { setLastRecipeScan(JSON.parse(localStorage.getItem("mpm.recipe.lastScan") ?? "null")); } catch {}
          }
        }}
      />

      <InformationModal open={showSubscriptionModal} onOpenChange={setShowSubscriptionModal} className="sm:max-w-md bg-black/90 text-white border-orange-500/40 backdrop-blur-lg" title={<span className="font-bold text-center block">{t("upgradeTitle")}</span>} description={t("upgradeDesc")}>
          <div className="mt-4 space-y-2 text-sm text-white/80">
            <div>• {t("upgradeItem1")}</div>
            <div>• {t("upgradeItem2")}</div>
            <div>• {t("upgradeItem3")}</div>
            <div>• {t("upgradeItem4")}</div>
          </div>
          <div className="mt-6 space-y-3">
            <Button
              className="w-full bg-orange-600 hover:bg-orange-700"
              onClick={() => {
                if (user) localStorage.setItem(`mpm.dismiss.subscriptionModal.${user.id}`, "true");
                setShowSubscriptionModal(false);
                setLocation("/pricing");
              }}
            >
              {t("explorePlans")}
            </Button>
            <Button
              variant="ghost"
              className="w-full text-orange-400 hover:bg-orange-500/10"
              onClick={() => {
                if (user) localStorage.setItem(`mpm.dismiss.subscriptionModal.${user.id}`, "true");
                setShowSubscriptionModal(false);
              }}
            >
              {t("continueCurrentPlan")}
            </Button>
          </div>
      </InformationModal>

      {showWorkspaceChooser && (
        <WorkspaceChooser
          onSelected={() => setShowWorkspaceChooser(false)}
        />
      )}
    </motion.div>
  );
}
