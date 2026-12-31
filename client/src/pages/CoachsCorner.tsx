/**
 * CoachsCorner.tsx — Chef's Corner conversational coaching interface
 *
 * Architecture:
 *   - Single bootstrap call → newest 20 messages, displayed oldest→newest
 *   - Cursor-based "load older" pagination — prepend without scroll jump
 *   - Per-message ⋯ menu → Delete (chat history only; coaching memory separate)
 *   - One open conversation per user; grows indefinitely in DB
 */

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { ASK_CHEF_TOPICS, readAskChefTopic } from "@/lib/askChefTopics";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Settings, Send, RotateCcw, Check, MoreHorizontal, Loader2, ArrowLeft, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CoachCornerQuestion } from "@shared/coachCornerTypes";
import { VoiceInputButton } from "@/components/voice/VoiceInputButton";
import { isChefConversationEnabled } from "@/lib/chefCornerExperience";
import { isChefConversationReliabilityEnabled, isChefFeatureScreenContextEnabled } from "@/lib/chefConversationReliabilityGate";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import CoachBubble, {
  ProfessionalBoundaryNotice, isConciergeMessage, type CoachStructuredResponse,
} from "@/components/coaching/CoachBubble";
import ChefResponseAvatar from "@/components/coaching/ChefResponseAvatar";

// ─── Types ────────────────────────────────────────────────────────────────────

interface UIMessage {
  id: string;
  role: "user" | "coach";
  content?: string;
  structured?: CoachStructuredResponse;
  createdAt: string;
}

interface MemberTurn {
  text: string;
  cid: string | null;
  turnId?: string;
}

interface MemberTurnResponse {
  conversationId: string;
  messageId: string;
  clientTurnId?: string;
  response: CoachStructuredResponse;
}

/** Keep a Development response beside its own submitted turn, never a later one. */
function placeTurnReply(messages: UIMessage[], turnId: string, reply: UIMessage): UIMessage[] {
  const index = messages.findIndex(message => message.id === `user-${turnId}`);
  if (index < 0 || messages.some(message => message.id === reply.id)) return messages;
  return [...messages.slice(0, index + 1), reply, ...messages.slice(index + 1)];
}

interface DbMessage {
  id: string;
  role: string;
  content: string;
  structured_payload: CoachStructuredResponse | null;
  created_at: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function logClearDiagnostic(
  outcome: "started" | "succeeded" | "failed" | "missing_id" | "duplicate_ignored",
  details: { status?: number; elapsedMs?: number;
    reason?: "http_error" | "network_error" | "unconfirmed_response" | "unexpected_error" } = {},
) {
  // Never include conversation/account IDs, message text, URLs or raw errors.
  const data = {
    outcome, ...details, online: navigator.onLine,
    touch: navigator.maxTouchPoints > 0, visibility: document.visibilityState,
  };
  if (outcome === "failed" || outcome === "missing_id") console.warn("[AskChefClear]", data);
  else console.info("[AskChefClear]", data);
}

function mapDbMessage(msg: DbMessage): UIMessage {
  if (msg.role === "user") {
    return { id: msg.id, role: "user", content: msg.content, createdAt: msg.created_at };
  }
  return {
    id: msg.id,
    role: "coach",
    structured: msg.structured_payload ?? {
      whatIFound: msg.content,
      whatItCouldMean: "",
      todayPlan: null,
      learningOpportunity: null,
    },
    createdAt: msg.created_at,
  };
}

function getAnswerLabel(
  question: CoachCornerQuestion,
  value: string | string[] | number | null | undefined
): string {
  if (value === null || value === undefined) return "Not answered";
  if (Array.isArray(value)) {
    const labels = value.map(
      (v) => question.options.find((o) => o.value === v)?.label ?? v
    );
    return labels.join(" · ") || "Not answered";
  }
  const strVal = String(value);
  return question.options.find((o) => o.value === strVal)?.label ?? strVal;
}

// ─── UserBubble ───────────────────────────────────────────────────────────────

function UserBubble({ content }: { content: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[80%] bg-orange-600 text-white rounded-2xl rounded-tr-sm px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">
        {content}
      </div>
    </div>
  );
}

// ─── ThinkingBubble ───────────────────────────────────────────────────────────

function ThinkingBubble() {
  return (
    <div className="flex justify-start">
      <div className="max-w-[90%]">
        <ChefResponseAvatar />
        <div className="bg-zinc-900 border border-white/10 rounded-2xl rounded-tl-sm px-5 py-4">
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="w-2 h-2 rounded-full bg-orange-400/50 animate-bounce"
                style={{ animationDelay: `${i * 0.18}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── MessageRow ───────────────────────────────────────────────────────────────
// Wraps a bubble with a ⋯ options button.
// Tap ⋯ → "Delete message" menu appears above the button.
// Deletion is chat-history only; extracted coaching memory is not touched.

function MessageRow({
  msg,
  openMenuId,
  setOpenMenuId,
  onDelete,
}: {
  msg: UIMessage;
  openMenuId: string | null;
  setOpenMenuId: (id: string | null) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useConsumerCopy();
  const isOpen = openMenuId === msg.id;
  const isUser = msg.role === "user";

  return (
    <div>
      {isUser ? (
        <UserBubble content={msg.content!} />
      ) : (
            <CoachBubble structured={msg.structured!} enableConcierge={isChefConversationEnabled()}
              emphasizeFeatureNames={isChefConversationReliabilityEnabled()} messageId={msg.id} />
      )}
      {/* ⋯ row — sits below each bubble, aligned to match the bubble side */}
      <div className={`flex ${isUser ? "justify-end pr-1" : "justify-start pl-1"} mt-0.5`}>
        <div className="relative">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(isOpen ? null : msg.id);
            }}
            className="p-1 rounded-full text-white/20 hover:text-white/55 hover:bg-white/8 transition-all"
            aria-label={t("Message options")}
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
          {isOpen && (
            <div
              className={`absolute ${isUser ? "right-0" : "left-0"} bottom-full mb-1 bg-zinc-900 border border-white/15 rounded-xl shadow-2xl z-50 overflow-hidden`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => onDelete(msg.id)}
                className="flex items-center px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/10 w-full text-left whitespace-nowrap transition-colors"
              >
                {t("Delete message")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── ProfileSheet ─────────────────────────────────────────────────────────────

function ProfileSheet({
  open,
  onClose,
  profile,
  questions,
  onFieldSave,
  onRetake,
  isSaving,
}: {
  open: boolean;
  onClose: () => void;
  profile: Record<string, unknown> | null;
  questions: CoachCornerQuestion[];
  onFieldSave: (questionId: string, value: string | string[]) => void;
  onRetake: () => void;
  isSaving: boolean;
}) {
  const [editingField, setEditingField] = useState<string | null>(null);

  useEffect(() => {
    if (!open) setEditingField(null);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-zinc-950 border border-white/10 text-white max-w-lg w-full max-h-[82dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-white/10 shrink-0">
          <DialogTitle className="text-white text-left text-base">
            My Coaching Profile
          </DialogTitle>
          <p className="text-xs text-white/50 text-left">
            These answers shape how Ask Chef communicates with you — not what the data says.
          </p>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto min-h-0">
          <div className="px-5 pt-4 pb-2 space-y-1.5">
            {questions.length === 0 && (
              <div className="py-8 text-center text-white/30 text-sm">Loading profile…</div>
            )}
            {questions.map((q) => {
              const rawValue = profile?.[q.target] as string | string[] | number | null | undefined;
              const answerLabel = getAnswerLabel(q, rawValue);
              const isEditing = editingField === q.id;
              const selectedValues = Array.isArray(rawValue)
                ? rawValue.map(String)
                : rawValue != null
                ? [String(rawValue)]
                : [];

              return (
                <div key={q.id} className="rounded-xl overflow-hidden border border-white/5">
                  <button
                    className={`w-full flex items-start justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      isEditing ? "bg-zinc-800" : "bg-zinc-900 hover:bg-zinc-800/70"
                    }`}
                    onClick={() => setEditingField(isEditing ? null : q.id)}
                    disabled={isSaving}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] text-white/85 font-medium leading-snug">{q.prompt}</p>
                      <p className="text-[12px] text-orange-400/70 mt-0.5 line-clamp-1">{answerLabel}</p>
                    </div>
                    <span className="text-white/20 text-[10px] mt-1 shrink-0 select-none">
                      {isEditing ? "▲" : "▼"}
                    </span>
                  </button>

                  {isEditing && (
                    <div className="bg-zinc-800/60 px-3 pt-1.5 pb-2 space-y-1 border-t border-white/5">
                      {q.options.map((opt) => {
                        const selected = selectedValues.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            disabled={isSaving}
                            onClick={() => {
                              if (q.multiSelect) {
                                const max = q.maxSelect ?? q.options.length;
                                let next: string[];
                                if (selected) {
                                  next = selectedValues.filter((v) => v !== opt.value);
                                } else {
                                  next = [...selectedValues, opt.value].slice(-max);
                                }
                                onFieldSave(q.id, next);
                              } else {
                                onFieldSave(q.id, opt.value);
                                setEditingField(null);
                              }
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left text-[13px] transition-colors border ${
                              selected
                                ? "bg-orange-600/15 text-orange-300 border-orange-500/25"
                                : "text-white/65 hover:bg-white/5 border-transparent"
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />}
                          </button>
                        );
                      })}
                      {q.multiSelect && (
                        <button
                          className="w-full text-center text-[12px] text-white/35 py-1.5 hover:text-white/55 transition-colors"
                          onClick={() => setEditingField(null)}
                        >
                          Done selecting
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="px-5 py-4">
            <button
              onClick={onRetake}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-white/10 text-white/40 text-sm hover:text-white/60 hover:border-white/20 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Retake full assessment
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Bootstrap response type ──────────────────────────────────────────────────
// Must match server/routes/coachingEngine.ts GET /bootstrap response exactly.

interface BootstrapData {
  profileCompleted: boolean;
  profile: Record<string, unknown> | null;
  conversationId: string | null;
  messages: DbMessage[];
  hasOlderMessages: boolean;
  dueFollowup: { id: string } | null;
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function CoachsCorner() {
  const { t } = useConsumerCopy();
  const conversationEnabled = isChefConversationEnabled();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [topic, setTopic] = useState(() => readAskChefTopic(window.location.search));
  useEffect(() => {
    if (!topic) return;
    setInputText(current => current || t(ASK_CHEF_TOPICS[topic].question));
    window.history.replaceState(window.history.state, "", window.location.pathname);
    // Once per visit; later language changes must not overwrite the member's draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const reliableConversation = isChefConversationEnabled() && isChefConversationReliabilityEnabled();
  const activeTurnRef = useRef<string | null>(null);
  const latestConversationRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; activeTurnRef.current = null; };
  }, []);
  useEffect(() => { latestConversationRef.current = conversationId; }, [conversationId]);
  const [showProfile, setShowProfile] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [localProfile, setLocalProfile] = useState<Record<string, unknown> | null>(null);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesInitialized = useRef(false);
  const followupFired = useRef(false);
  // Used to skip the auto-scroll effect when older messages are prepended
  const didLoadOlderRef = useRef(false);
  // Stores scroll position before prepend so we can restore it after render
  const scrollPreserveRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  // Captured at the moment the trash icon is tapped so that confirm-time
  // state races (bootstrap re-run, invalidation) can't nullify the ID.
  const pendingClearId = useRef<string | null>(null);
  const clearInFlight = useRef(false);
  const clearStartedAt = useRef(0);
  const followNewestRef = useRef(true);
  const forceNewestRef = useRef(true);
  const [keyboardInsets, setKeyboardInsets] = useState({ top: 0, bottom: 0 });

  // Keep this bounded conversation pane inside the visible keyboard viewport.
  // No global viewport/scroll-owner changes; native resize already yields zero.
  useEffect(() => {
    if (!conversationEnabled || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const update = () => setKeyboardInsets({
      top: Math.max(0, viewport.offsetTop),
      bottom: Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop),
    });
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [conversationEnabled]);

  // ── Bootstrap query ────────────────────────────────────────────────────────
  const bootstrapQuery = useQuery<BootstrapData>({
    queryKey: ["/api/coach/bootstrap"],
    staleTime: 30 * 1000,       // 30 s — serve cache while refetch runs in background
    gcTime: 5 * 60 * 1000,      // 5 min — keep entry in memory between page visits
    retry: (failureCount, error: any) => {
      if (error?.status >= 400 && error?.status < 500) return false;
      return failureCount < 2;
    },
  });

  // One-shot initialization: run exactly once when bootstrap first succeeds.
  // messagesInitialized ref prevents re-running on subsequent re-fetches
  // (e.g. after a profile patch invalidates the query).
  useEffect(() => {
    if (!bootstrapQuery.data || messagesInitialized.current) return;
    // A return visit can have an older cached snapshot while the invalidated
    // history refetches. Don't permanently initialize from that snapshot.
    if (conversationEnabled && (bootstrapQuery.isFetching || !bootstrapQuery.isSuccess)) return;
    const { profileCompleted, conversationId: convId, messages: dbMessages, hasOlderMessages: hasOlder } = bootstrapQuery.data;

    if (!conversationEnabled && !profileCompleted) {
      setLocation("/coach-corner/intake");
      return;
    }

    messagesInitialized.current = true;
    if (convId) setConversationId(convId);
    setMessages(dbMessages.map(mapDbMessage));
    setHasOlderMessages(hasOlder ?? false);
  }, [bootstrapQuery.data, bootstrapQuery.isFetching, bootstrapQuery.isSuccess, setLocation, conversationEnabled]);

  // Profile sync: runs on every bootstrap fetch (including re-fetches after a
  // profile patch). Kept separate from the one-shot messages effect so the
  // messagesInitialized guard never blocks profile label updates.
  useEffect(() => {
    const profile = bootstrapQuery.data?.profile;
    if (!profile) return;
    setLocalProfile(profile);
  }, [bootstrapQuery.data?.profile]);

  // ── Async follow-up delivery ───────────────────────────────────────────────
  useEffect(() => {
    if (conversationEnabled) return;
    const data = bootstrapQuery.data;
    if (!data?.dueFollowup?.id || followupFired.current) return;
    if (!messagesInitialized.current) return;

    followupFired.current = true;
    const followupId = data.dueFollowup.id;
    const convId = data.conversationId ?? null;

    (async () => {
      try {
        const deliverResult = await apiRequest(`/api/coach/followup/${followupId}/deliver`, {
          method: "POST",
        });
        if ((deliverResult?.success || deliverResult?.alreadyDelivered) && convId) {
          const refreshed = (await apiRequest(
            `/api/coach/conversation/${convId}/messages`
          )) as { messages: DbMessage[] };
          if (refreshed?.messages) {
            setMessages(refreshed.messages.map(mapDbMessage));
          }
        }
      } catch {
        // Non-fatal — follow-up will arrive on next cron tick
      }
    })();
  }, [bootstrapQuery.data, conversationEnabled]);

  // ── Close ⋯ menu on outside click ─────────────────────────────────────────
  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    document.addEventListener("click", close, true);
    return () => document.removeEventListener("click", close, true);
  }, [openMenuId]);

  // ── Questions (loaded on demand for profile sheet) ─────────────────────────
  const questionsQuery = useQuery<{ questions: CoachCornerQuestion[] }>({
    queryKey: ["/api/coach-corner/questions"],
    enabled: !conversationEnabled && showProfile,
  });

  // ── Auto-scroll to bottom on new messages ──────────────────────────────────
  // Skipped when didLoadOlderRef is true — scroll preservation handles that case.
  useEffect(() => {
    if (didLoadOlderRef.current) return;
    if (conversationEnabled) {
      // Initial hydration updates messages on the next render; retain the
      // one-time immediate positioning until that history actually exists.
      if (!messages.length && !isLoading) return;
      if (!forceNewestRef.current && !followNewestRef.current) return;
      const container = scrollContainerRef.current;
      container?.scrollTo({ top: container.scrollHeight, behavior: forceNewestRef.current ? "auto" : "smooth" });
      forceNewestRef.current = false;
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading, conversationEnabled]);

  // ── Restore scroll position after older messages are prepended ────────────
  useEffect(() => {
    if (!didLoadOlderRef.current) return;
    didLoadOlderRef.current = false;
    const container = scrollContainerRef.current;
    const saved = scrollPreserveRef.current;
    if (!container || !saved) return;
    container.scrollTop = container.scrollHeight - saved.scrollHeight + saved.scrollTop;
    scrollPreserveRef.current = null;
  }, [messages]);

  // ── Load older messages (cursor-based) ────────────────────────────────────
  const handleLoadOlder = useCallback(async () => {
    const cid = conversationId ?? bootstrapQuery.data?.conversationId;
    const oldestId = messages[0]?.id;
    if (!cid || !oldestId || isLoadingOlder) return;

    // Record scroll position before prepending
    const container = scrollContainerRef.current;
    if (container) {
      scrollPreserveRef.current = {
        scrollHeight: container.scrollHeight,
        scrollTop: container.scrollTop,
      };
    }
    didLoadOlderRef.current = true;
    setIsLoadingOlder(true);

    try {
      const result = (await apiRequest(
        `/api/coach/messages/older?conversationId=${cid}&beforeId=${oldestId}`
      )) as { messages: DbMessage[]; hasMore: boolean };

      if (result.messages.length > 0) {
        setMessages((prev) => [...result.messages.map(mapDbMessage), ...prev]);
      } else {
        // Nothing came back — don't trigger scroll restoration
        didLoadOlderRef.current = false;
        scrollPreserveRef.current = null;
      }
      setHasOlderMessages(result.hasMore ?? false);
    } catch {
      didLoadOlderRef.current = false;
      scrollPreserveRef.current = null;
    } finally {
      setIsLoadingOlder(false);
    }
  }, [conversationId, bootstrapQuery.data, messages, isLoadingOlder]);

  // ── Send message ──────────────────────────────────────────────────────────
  const sendMutation = useMutation({
    ...(reliableConversation ? { retry: false } : {}),
    mutationFn: async ({ text, cid, turnId }: MemberTurn) => {
      const result = await apiRequest<MemberTurnResponse>("/api/coach/message", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          specialization: "corner",
          ...(isChefFeatureScreenContextEnabled() ? {
            featureScreenContext: { currentRoute: window.location.pathname },
          } : {}),
          ...(cid ? { conversationId: cid } : {}),
          ...(turnId ? { clientTurnId: turnId } : {}),
        }),
      });
      if (turnId && (result.clientTurnId !== turnId || !result.messageId || !result.conversationId ||
        (cid && result.conversationId !== cid))) {
        throw new Error("Chef response did not match the submitted turn");
      }
      return result;
    },
    onSuccess: (data: MemberTurnResponse, variables: MemberTurn) => {
      if (variables.turnId && (!mountedRef.current || activeTurnRef.current !== variables.turnId)) return;
      if (variables.turnId) latestConversationRef.current = data.conversationId;
      setConversationId(data.conversationId);
      setMessages((prev) => {
        const reply: UIMessage = {
          id: data.messageId,
          role: "coach",
          structured: data.response,
          createdAt: new Date().toISOString(),
        };
        return variables.turnId ? placeTurnReply(prev, variables.turnId, reply) : [...prev, reply];
      });
      setIsLoading(false);
      if (conversationEnabled) {
        // Refresh on the next visit, not once per turn while chatting.
        queryClient.invalidateQueries({ queryKey: ["/api/coach/bootstrap"], refetchType: "none" });
      }
    },
    onError: (_error, variables: MemberTurn) => {
      if (variables.turnId && (!mountedRef.current || activeTurnRef.current !== variables.turnId)) return;
      setIsLoading(false);
      setMessages((prev) => {
        const reply: UIMessage = {
          id: `err-${variables.turnId ?? Date.now()}`,
          role: "coach",
          structured: {
            whatIFound: t("I ran into a problem processing your message. This is usually temporary."),
            whatItCouldMean: t("Try again in a moment."),
            todayPlan: null,
            learningOpportunity: null,
          },
          createdAt: new Date().toISOString(),
        };
        return variables.turnId ? placeTurnReply(prev, variables.turnId, reply) : [...prev, reply];
      });
    },
    onSettled: (_data, _error, variables: MemberTurn) => {
      if (variables.turnId && activeTurnRef.current === variables.turnId) activeTurnRef.current = null;
    },
  });

  const handleSend = useCallback(() => {
    const text = (reliableConversation ? textareaRef.current?.value ?? inputText : inputText).trim();
    if (!text || isLoading || clearInFlight.current ||
      (reliableConversation && (activeTurnRef.current || bootstrapQuery.isFetching && !messagesInitialized.current ||
        bootstrapQuery.isError && !messagesInitialized.current))) return;
    const turnId = reliableConversation ? crypto.randomUUID() : undefined;
    if (turnId) activeTurnRef.current = turnId;

    if (conversationEnabled) {
      followNewestRef.current = true;
      forceNewestRef.current = true;
    }
    setInputText("");
    setMessages((prev) => [
      ...prev,
      {
        id: `user-${turnId ?? Date.now()}`,
        role: "user",
        content: text,
        createdAt: new Date().toISOString(),
      },
    ]);
    setIsLoading(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    sendMutation.mutate({ text, cid: reliableConversation ? latestConversationRef.current : conversationId, turnId });
  }, [inputText, isLoading, conversationId, sendMutation, conversationEnabled, reliableConversation,
    bootstrapQuery.isFetching, bootstrapQuery.isError]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (reliableConversation && (e.nativeEvent.isComposing || e.keyCode === 229)) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  // ── Profile field patch ────────────────────────────────────────────────────
  const patchMutation = useMutation({
    mutationFn: (answers: Record<string, string | string[]>) =>
      apiRequest("/api/coach-corner/profile", {
        method: "PATCH",
        body: JSON.stringify({ answers }),
      }),
    onSuccess: (data: { profile: Record<string, unknown> }) => {
      setLocalProfile(data.profile);
      queryClient.invalidateQueries({ queryKey: ["/api/coach/bootstrap"] });
    },
  });

  const handleFieldSave = (questionId: string, value: string | string[]) => {
    const question = questionsQuery.data?.questions.find((q) => q.id === questionId);
    if (question && localProfile) {
      setLocalProfile({ ...localProfile, [question.target]: value });
    }
    patchMutation.mutate({ [questionId]: value });
  };

  // ── Delete individual message ──────────────────────────────────────────────
  // Optimistic: remove from UI immediately, restore on server error.
  // Deletes the chat message ONLY — extracted coaching memory is not affected.
  const deleteMsgMutation = useMutation({
    mutationFn: (msgId: string) =>
      apiRequest(`/api/coach/message/${msgId}`, { method: "DELETE" }),
    onSuccess: () => {
      if (conversationEnabled) {
        queryClient.invalidateQueries({ queryKey: ["/api/coach/bootstrap"], refetchType: "none" });
      }
    },
    onMutate: async (msgId: string) => {
      const previous = messages.find((m) => m.id === msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      setOpenMenuId(null);
      return { previous };
    },
    onError: (_err: unknown, _msgId: string, context: any) => {
      // Restore the deleted message at its original chronological position
      if (context?.previous) {
        const msg = context.previous as UIMessage;
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.createdAt > msg.createdAt);
          if (idx === -1) return [...prev, msg];
          return [...prev.slice(0, idx), msg, ...prev.slice(idx)];
        });
      }
    },
  });

  const handleDeleteMessage = useCallback(
    (msgId: string) => {
      deleteMsgMutation.mutate(msgId);
    },
    [deleteMsgMutation]
  );

  // ── Clear conversation ─────────────────────────────────────────────────────
  const clearMutation = useMutation({
    retry: false,
    mutationFn: async (cid: string) => {
      const result = await apiRequest<{ success?: boolean }>(
        `/api/coach/conversation/${encodeURIComponent(cid)}`, { method: "DELETE" },
      );
      if (result?.success !== true) throw new Error("Deletion was not confirmed");
      return result;
    },
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: ["/api/coach/bootstrap"] });
      // Remove the old cached snapshot before allowing initialization again.
      queryClient.setQueryData<BootstrapData>(["/api/coach/bootstrap"], (previous) =>
        previous ? { ...previous, conversationId: null, messages: [], hasOlderMessages: false,
          dueFollowup: null } : previous);
      // Reset all local state — page returns to empty state immediately
      setMessages([]);
      if (reliableConversation) {
        activeTurnRef.current = null;
        latestConversationRef.current = null;
        setIsLoading(false);
      }
      setConversationId(null);
      setHasOlderMessages(false);
      setShowClearConfirm(false);
      setClearError(null);
      pendingClearId.current = null;
      messagesInitialized.current = false;
      followupFired.current = false;
      logClearDiagnostic("succeeded", { elapsedMs: Date.now() - clearStartedAt.current });
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/bootstrap"] });
    },
    onError: (error) => {
      const match = error instanceof Error ? /^(\d{3}):/.exec(error.message) : null;
      const status = match ? Number(match[1]) : undefined;
      setClearError(status === 401
        ? t("Your session may have expired. Your messages are still shown. Sign in again, then retry.")
        : status === 403
          ? t("Clearing wasn't authorized. Your messages are still shown. Check your access, then retry.")
          : t("We couldn't confirm that the conversation was cleared. Your messages are still shown. Please try again."));
      const reason = status ? "http_error"
        : error instanceof TypeError ? "network_error"
          : error instanceof Error && error.message === "Deletion was not confirmed"
            ? "unconfirmed_response" : "unexpected_error";
      logClearDiagnostic("failed", { status, reason, elapsedMs: Date.now() - clearStartedAt.current });
    },
    onSettled: () => { clearInFlight.current = false; },
  });

  const handleClear = () => {
    if (reliableConversation && activeTurnRef.current) {
      setClearError(t("Wait for Chef to finish replying before clearing this conversation."));
      return;
    }
    if (clearInFlight.current || clearMutation.isPending) {
      logClearDiagnostic("duplicate_ignored");
      return;
    }
    // Prefer the ID captured when the trash icon was tapped.
    // Fall back to live state / bootstrap data for safety.
    const cid = pendingClearId.current ?? conversationId ?? bootstrapQuery.data?.conversationId ?? null;
    if (!cid) {
      setClearError(t("This conversation isn't ready to clear. Close this dialog and let your conversation finish restoring, then try again. Your messages are still shown."));
      logClearDiagnostic("missing_id");
      return;
    }
    pendingClearId.current = cid;
    clearInFlight.current = true;
    clearStartedAt.current = Date.now();
    setClearError(null);
    logClearDiagnostic("started");
    clearMutation.mutate(cid);
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  const bootstrapLoading = bootstrapQuery.isLoading ||
    (conversationEnabled && !messagesInitialized.current && bootstrapQuery.isFetching);
  const historyUnavailable = conversationEnabled && !messagesInitialized.current && bootstrapQuery.isError;
  const bootstrapReady = bootstrapQuery.isSuccess && (conversationEnabled || (bootstrapQuery.data?.profileCompleted ?? false));
  const hasMessages = messages.length > 0;

  return (
    <div
      className={conversationEnabled
        ? "text-white flex flex-col fixed inset-0 z-40 min-h-0 overflow-hidden lg:absolute"
        : "text-white flex flex-col h-full"}
      data-testid={conversationEnabled ? "ask-chef-pane" : undefined}
      style={{
        ...(conversationEnabled ? { top: keyboardInsets.top, bottom: keyboardInsets.bottom } : {}),
        paddingTop: "env(safe-area-inset-top, 0px)",
        backgroundImage:
          "linear-gradient(rgba(0,0,0,0.30), rgba(0,0,0,0.25)), url('/images/chefs-corner-bg.jpg')",
        backgroundSize: "cover",
        backgroundPosition: "center 30%",
      }}
    >
      <div className="flex-1 flex flex-col w-full max-w-2xl mx-auto min-h-0">

        {/* Header */}
        <div className={conversationEnabled
          ? "shrink-0 bg-black/50 backdrop-blur-md flex items-center justify-between px-4 md:pr-28 lg:pr-4 h-14"
          : "shrink-0 bg-black/50 backdrop-blur-md flex items-center justify-between px-4 h-14"}>
          <button
            onClick={() => {
              if (conversationEnabled) {
                setLocation("/dashboard");
                return;
              }
              if (window.history.length <= 1) {
                setLocation("/");
              } else {
                window.history.back();
              }
            }}
            className="flex items-center gap-1 h-11 px-2 rounded-full text-orange-400 font-medium"
            aria-label={t("Go back")}
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="text-xs">{t("Back")}</span>
          </button>
          <h1 className="text-base font-bold text-white truncate">Ask Chef</h1>
          <div className="flex items-center gap-2">
            <HowThisWorksLink featureKey="askChef" labelKey="tutorialControl.howItWorks" inline />
            {hasMessages && (
              <button
                onClick={() => {
                  if (clearInFlight.current) return;
                  // Capture the ID now, while the conversation is definitely
                  // present (button is only rendered when hasMessages is true).
                  // This avoids the race where state / bootstrap data could be
                  // stale by the time the confirm button fires.
                  pendingClearId.current =
                    conversationId ?? bootstrapQuery.data?.conversationId ?? null;
                  setClearError(null);
                  setShowClearConfirm(true);
                }}
                disabled={clearMutation.isPending || isLoading || isLoadingOlder}
                className="flex items-center gap-1.5 px-3 h-8 rounded-full bg-white/8 border border-white/15 text-white/50 text-xs hover:text-red-400 hover:border-red-500/30 hover:bg-red-500/10 transition-colors disabled:opacity-40"
                aria-label={t("Clear conversation")}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t("Clear")}
              </button>
            )}
            {!conversationEnabled && <button
              onClick={() => setShowProfile(true)}
              disabled={!bootstrapReady}
              className="flex items-center gap-1.5 px-3 h-8 rounded-full bg-white/8 border border-white/15 text-white/70 text-xs hover:text-white hover:bg-white/12 transition-colors disabled:opacity-40 disabled:cursor-default"
              aria-label={t("Edit coaching profile")}
            >
              <Settings className="w-3.5 h-3.5" />
              {t("Edit profile")}
            </button>}
          </div>
        </div>

        {/* Message area */}
        <div ref={scrollContainerRef}
          data-testid={conversationEnabled ? "ask-chef-history" : undefined}
          onScroll={conversationEnabled ? () => {
            const container = scrollContainerRef.current;
            if (container) followNewestRef.current =
              container.scrollHeight - container.clientHeight - container.scrollTop < 80;
          } : undefined}
          className={conversationEnabled
            ? "flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-5"
            : "flex-1 overflow-y-auto px-4 py-5"}>
          {historyUnavailable ? (
            <div role="alert" className="py-8 text-center text-sm text-white/80">
              <p>{t("Your conversation couldn't be restored. Your saved messages have not been cleared.")}</p>
              <button onClick={() => bootstrapQuery.refetch()} className="mt-3 underline">
                {t("Retry loading conversation")}
              </button>
            </div>
          ) : bootstrapLoading ? (
            <div className="flex items-center justify-center min-h-[58vh]">
              <div className="flex items-center gap-1.5">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="w-2 h-2 rounded-full bg-orange-400/40 animate-bounce"
                    style={{ animationDelay: `${i * 0.18}s` }}
                  />
                ))}
              </div>
            </div>
          ) : !hasMessages && conversationEnabled ? (
            <div className="flex justify-start py-1" data-testid="ask-chef-welcome">
              <div className="max-w-[90%]">
                <ChefResponseAvatar />
                <div className="bg-zinc-900 border border-white/10 rounded-2xl rounded-tl-sm px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap break-words">
                  {t("Hey there! How are you doing? I'm Ask Chef, your personal platform concierge.\n\nMy job is to help you navigate My Perfect Meals and get you to the right place to create your perfect meal.\n\nUsing me is simple. Just tell me what you're looking for. For example, you can say:\n\n• I want to make a meal at home.\n• I'm looking for a restaurant.\n• I want to make a strawberry smoothie.\n• I'm craving something sweet.\n• I have food in my refrigerator and don't know what to make.\n• I need help shopping for groceries.\n• I want to make lasagna.\n\nYou don't need to know the names of our features. Just talk to me naturally and tell me what you want to accomplish.\n\nOnce I understand what you're looking for, I'll recommend the right feature and ask if you'd like to go there. When you're ready, I'll give you a button that takes you to that feature, where you can personalize and create what you're looking for.\n\nI can also help you understand how the platform works and where to find its nutrition and lifestyle tools.\n\nSo, what are you looking for today?")}
                </div>
              </div>
            </div>
          ) : !hasMessages ? (
            <div className="flex flex-col items-center justify-center min-h-[58vh] text-center select-none">
              <img
                src="/assets/ChefBlackApron.png"
                alt={conversationEnabled ? "Flame Chef" : "Coach"}
                width={176}
                height={176}
                className="w-44 h-44 mb-3 object-contain"
              />
              <h2 className="text-2xl font-bold text-white mb-2">
                {conversationEnabled ? t("How can I help you today?") : t("What's on your mind?")}
              </h2>
              <p className="text-sm text-white max-w-[240px] leading-relaxed drop-shadow-md">
                {conversationEnabled ? t("Ask about nutrition or anything in My Perfect Meals.") : t("Your data, your patterns — let's figure it out together.")}
              </p>
            </div>
          ) : (
            <div className="space-y-5 py-1">
              {/* Load older messages button — cursor-based, preserves scroll */}
              {hasOlderMessages && (
                <div className="flex justify-center pb-1">
                  <button
                    onClick={handleLoadOlder}
                    disabled={isLoadingOlder}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-full text-xs text-white/50 bg-black/30 border border-white/10 hover:text-white/70 hover:bg-black/50 transition-all disabled:opacity-40"
                  >
                    {isLoadingOlder ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        {t("Loading…")}
                      </>
                    ) : (
                      t("Load older messages")
                    )}
                  </button>
                </div>
              )}

              {messages.map((msg) => (
                <MessageRow
                  key={msg.id}
                  msg={msg}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                  onDelete={handleDeleteMessage}
                />
              ))}
              {isLoading && <ThinkingBubble />}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input bar */}
        <div
          data-testid={conversationEnabled ? "ask-chef-composer" : undefined}
          className="shrink-0 bg-black/50 backdrop-blur-md px-4 pt-3"
          style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom, 16px))" }}
        >
          {topic && (
            <div data-testid="ask-chef-topic" className="mb-2 max-h-32 overflow-y-auto rounded-xl border border-orange-500/30 bg-zinc-900 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-orange-400">{t(ASK_CHEF_TOPICS[topic].title)}</p>
                <button type="button" onClick={() => setTopic(null)} className="min-h-8 shrink-0 text-xs text-white underline">
                  {t("Close")}
                </button>
              </div>
              <p className="text-xs leading-relaxed text-white/80">{t(ASK_CHEF_TOPICS[topic].about)}</p>
            </div>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5 sm:flex">
            <Textarea
              ref={textareaRef}
              value={inputText}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              placeholder={t("Ask me anything...")}
              disabled={isLoading || clearMutation.isPending || bootstrapLoading || historyUnavailable}
              rows={1}
              className="col-span-2 w-full min-w-0 sm:w-auto sm:flex-1 resize-none bg-zinc-900 border border-white/25 text-white placeholder:text-white/45 text-sm rounded-xl py-3 px-4 focus:outline-none focus:ring-1 focus:ring-orange-500/60 focus:border-orange-500/50 disabled:opacity-50 transition-colors"
              style={{ lineHeight: "1.5", minHeight: "44px", maxHeight: "120px" }}
            />
            <VoiceInputButton
              value={inputText}
              onChange={setInputText}
              disabled={isLoading || clearMutation.isPending || bootstrapLoading || historyUnavailable}
              label={t("Use voice input for Ask Chef")}
              className="min-w-0 justify-self-start shrink-0 [&_button]:min-h-11"
            />
            <Button
              onClick={handleSend}
              disabled={!inputText.trim() || isLoading || clearMutation.isPending || bootstrapLoading || historyUnavailable}
              size="icon"
              className="w-11 h-11 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-40 disabled:bg-zinc-700 shrink-0 transition-colors"
              aria-label={t("Send message")}
            >
              <Send className="w-4 h-4 text-white" />
            </Button>
          </div>
          {isChefConversationEnabled() && messages.some(msg => msg.structured && isConciergeMessage(msg.structured)) &&
            <div className="mt-2"><ProfessionalBoundaryNotice /></div>}
        </div>

      </div>

      {/* Behavioral Profile sheet */}
      {!conversationEnabled && <ProfileSheet
        open={showProfile}
        onClose={() => setShowProfile(false)}
        profile={localProfile}
        questions={questionsQuery.data?.questions ?? []}
        onFieldSave={handleFieldSave}
        onRetake={() => {
          setShowProfile(false);
          setLocation("/coach-corner/intake");
        }}
        isSaving={patchMutation.isPending}
      />}

      {/* Clear conversation confirmation */}
      <Dialog open={showClearConfirm} onOpenChange={(v) => {
        if (!v && !clearInFlight.current) {
          setShowClearConfirm(false);
          setClearError(null);
          pendingClearId.current = null;
        }
      }}>
        <DialogContent showCloseButton={!clearMutation.isPending} aria-describedby="chef-clear-description"
          className="bg-zinc-950 border border-white/10 text-white max-w-sm w-full p-6">
          <DialogHeader>
            <DialogTitle className="text-white text-base">{t("Clear this conversation?")}</DialogTitle>
          </DialogHeader>
          <p id="chef-clear-description" className="text-sm text-white/55 mt-1 leading-relaxed">
            {conversationEnabled
              ? t("All messages will be permanently deleted. Only the chat history is removed.")
              : t("All messages will be permanently deleted. Your coaching profile stays intact — only the chat history is removed.")}
          </p>
          {clearError && <p role="alert" className="mt-3 text-sm text-red-300">{clearError}</p>}
          <div className="flex gap-3 mt-5">
            <button
              onClick={() => setShowClearConfirm(false)}
              disabled={clearMutation.isPending}
              className="flex-1 py-2.5 rounded-xl border border-white/15 text-white/60 text-sm hover:text-white hover:border-white/25 transition-colors disabled:opacity-40"
            >
              {t("Cancel")}
            </button>
            <button
              onClick={handleClear}
              disabled={clearMutation.isPending}
              className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
            >
              {clearMutation.isPending ? t("Clearing…") : clearError ? t("Try again") : t("Clear")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
