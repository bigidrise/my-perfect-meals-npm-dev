/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { readFileSync } from "node:fs";

const mockNavigate = jest.fn();
let mockLanguage = "en";
let mockUser = { id: "synthetic-client", professionalRole: "business", isProCare: true, subscriptionStatus: "active", plan: "clinical", nickname: undefined as string | undefined, firstName: undefined as string | undefined };
const mockFetch = jest.fn();
jest.mock("wouter", () => ({ useLocation: () => ["/dashboard", mockNavigate] }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: mockUser, loading: false }) }));
jest.mock("@/contexts/OrgContext", () => ({ useOrgFlag: () => false }));
jest.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: undefined }) }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({
  i18n: {
    language: mockLanguage,
    resolvedLanguage: mockLanguage,
  },
  t: (key: string, options?: { name?: string; date?: string; text?: string; ns?: string }) => {
    if (key.startsWith("studioMessages.") && options?.ns === "translation") {
      const catalog = mockLanguage === "es"
        ? require("@/i18n/locales/es.json")
        : require("@/i18n/locales/en.json");
      const value = catalog.studioMessages[key.slice("studioMessages.".length)];
      if (typeof value !== "string") {
        throw new Error(`Missing ${mockLanguage} translation: ${key}`);
      }
      return value
        .replace("{{date}}", options?.date ?? "")
        .replace("{{text}}", options?.text ?? "");
    }
    return key === "Messages" && mockLanguage === "es" ? require("@/i18n/consumerJourney").consumerSpanish.Messages :
      key === "greeting" ? `Welcome back, ${options?.name}!` :
      key === "hubLabel" ? (mockLanguage === "es" ? "Centro" : "Hub") : key;
  },
}) }));
jest.mock("@/features/coachCornerFlag", () => ({ COACHES_CORNER_ENABLED: false }));
jest.mock("@/lib/auth", () => ({ getAuthHeaders: () => ({}) }));
jest.mock("@/lib/resolveApiBase", () => ({ apiUrl: (path: string) => path }));
jest.mock("@/lib/subscriptionCheck", () => ({ hasPaidPlan: () => true, hasActivePaidSubscription: () => true }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => false }));
jest.mock("@/hooks/useProUnreadCount", () => ({ useProUnreadCount: () => 0 }));
jest.mock("@/hooks/useMyPerfectMenuBuilder", () => ({ useMyPerfectMenuBuilder: () => ({}) }));
jest.mock("@/contexts/UpgradeModalContext", () => ({ useUpgradeModal: () => ({ openUpgradeModal: jest.fn() }) }));
jest.mock("@/components/copilot/CopilotContext", () => ({ useCopilot: () => ({ open: jest.fn() }) }));
jest.mock("@/components/WorkspaceChooser", () => ({ WorkspaceChooser: () => <div>UNEXPECTED WORKSPACE CHOOSER</div> }));
jest.mock("@/components/ProfileSheet", () => ({ ProfileSheet: ({ children }: any) => <>{children}</> }));
jest.mock("@/components/MedicalSourcesInfo", () => ({ MedicalSourcesInfo: () => null }));
jest.mock("@/hooks/useReleaseNotice", () => ({ useReleaseNotice: () => ({ pending: false }) }));
jest.mock("@/components/icons/HubControlIcon", () => jest.requireActual("@/components/icons/HubControlIcon"));
jest.mock("@/components/BugReportButton", () => ({ BugReportButton: () => null }));
jest.mock("@/components/dashboard/ComplianceCard", () => ({ ComplianceCard: () => null }));
jest.mock("@/components/dashboard/HydrationDashboardCard", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/PatternAlertBanner", () => ({ PatternAlertBanner: () => null }));
jest.mock("@/components/TipsBanner", () => ({ TipsBanner: () => null }));
jest.mock("@/components/InspirationCaptureModal", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/MacroScanModal", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/protocol/NutritionPersonalizationSummaryCard", () => ({ NutritionPersonalizationSummaryCard: () => null }));
jest.mock("@/components/dashboard/GettingStartedCard", () => ({ GettingStartedCard: () => null }));
jest.mock("@/components/WhatsNewCard", () => ({ WhatsNewCard: () => null }));
jest.mock("@/components/TrialStatusCard", () => ({ TrialStatusCard: () => null }));
jest.mock("@/components/QuickStartPopover", () => ({ QuickStartPopover: () => null }));
jest.mock("@/components/ace/CoachCornerCard", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ui/universal-modal", () => ({ InformationModal: () => null }));
jest.mock("@/lib/studioVoicePlayback", () => ({ loadStudioVoicePlayback: jest.fn(), StudioVoicePlaybackError: Error }));
jest.mock("@/lib/studioVideoPlayback", () => ({ loadStudioVideoPlayback: jest.fn(), StudioVideoPlaybackError: Error }));

import DashboardNew from "@/pages/DashboardNew";

const incoming = { id: "synthetic-incoming", sender: "pro", contentType: "text", body: "Synthetic provider greeting", createdAt: "2026-10-16T10:00:00Z" };
let failStatus = 503;
let replies: unknown[] = [];
function ok(body: unknown) { return { ok: true, status: 200, json: async () => body }; }

beforeEach(() => {
  mockLanguage = "en";
  mockUser = { ...mockUser, id: "synthetic-client", nickname: undefined, firstName: undefined };
  window.scrollTo = jest.fn();
  localStorage.clear();
  sessionStorage.clear();
  mockNavigate.mockReset();
  mockFetch.mockReset();
  replies = [];
  failStatus = 503;
  global.fetch = mockFetch;
  mockFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/client/tablet") return ok({ messages: [incoming, ...replies] });
    if (path === "/api/client/tablet/message") {
      if (failStatus) return { ok: false, status: failStatus, json: async () => ({ error: "DO NOT EXPOSE PRIVATE SQL" }) };
      const entry = { ...incoming, id: "synthetic-reply", sender: "client", body: JSON.parse(init?.body as string).body };
      replies.push(entry);
      return { ...ok({ entry }), status: 201 };
    }
    return ok({});
  });
});

async function openConversation() {
  render(<DashboardNew />);
  fireEvent.click(screen.getByTestId("client-messages-entry"));
  await screen.findByText(incoming.body);
  return screen.getByPlaceholderText("replyCoach") as HTMLTextAreaElement;
}

describe("real Dashboard client panel with isolated synthetic dependencies", () => {
  it("opens the signed-in client's messages from a notification link", async () => {
    window.history.replaceState(null, "", "/dashboard?open=messages");
    render(<DashboardNew />);
    expect(await screen.findByText(incoming.body)).toBeInTheDocument();
    expect(mockFetch.mock.calls.map(([path]) => path)).toContain("/api/client/tablet");
    expect(window.location.search).toBe("");
  });

  it("leaves messages closed on an ordinary dashboard visit", () => {
    window.history.replaceState(null, "", "/dashboard");
    render(<DashboardNew />);
    expect(screen.queryByPlaceholderText("replyCoach")).not.toBeInTheDocument();
  });

  it.each(["en", "es"])(
    "localizes video states and preserves original transcripts in %s",
    async language => {
      mockLanguage = language;

      const catalog = language === "es"
        ? require("@/i18n/locales/es.json").studioMessages
        : require("@/i18n/locales/en.json").studioMessages;

      const states = [
        ["deleted", "videoDeleted"],
        ["expired", "videoExpired"],
        ["transcription_failed", "videoVerificationFailed"],
        ["moderation_failed", "videoModerationFailed"],
        ["deletion_failed", "videoCleanupPending"],
        ["pending", "videoVerificationPending"],
        ["ready", null],
        ["expiration_pending", null],
      ] as const;

      const expiresAt = "2026-12-02T12:15:00Z";

      replies = states.map(([state], index) => ({
        ...incoming,
        id: `synthetic-video-${index}`,
        sender: "client",
        contentType: "video",
        body: "Synthetic video message",
        videoMediaState: state,
        videoTranscriptStatus: "completed",
        transcript: `Original synthetic transcript ${index}`,
        videoDurationSec: 30,
        videoExpiresAt: state === "expiration_pending"
          ? expiresAt
          : null,
      }));

      await openConversation();

      for (const [, key] of states) {
        if (key) {
          expect(await screen.findByText(catalog[key]))
            .toBeInTheDocument();
        }
      }

      expect(screen.getAllByText(catalog.clientVideoRetention))
        .toHaveLength(states.length);

      for (let index = 0; index < states.length; index++) {
        expect(screen.getByText(
          `Original synthetic transcript ${index}`
        )).toBeInTheDocument();
      }

      expect(screen.getAllByLabelText(
        catalog.deleteVideoFromHistory
      )).toHaveLength(states.length);

      expect(screen.getAllByTitle(catalog.deleteForMe))
        .toHaveLength(states.length);

      expect(screen.getAllByRole("button", {
        name: "Watch video",
      })).toHaveLength(2);

      const expectedExpiry = catalog.availableUntil.replace(
        "{{date}}",
        new Date(expiresAt).toLocaleString(language)
      );

      expect(screen.getByText(expectedExpiry))
        .toBeInTheDocument();

      const created = new Date(incoming.createdAt);

      const expectedTimestamp =
        created.toLocaleDateString(language, {
          month: "short",
          day: "numeric",
        }) + " " +
        created.toLocaleTimeString(language, {
          hour: "numeric",
          minute: "2-digit",
        });

      const timestampMatches = screen.getAllByText(
        (_, element) =>
          element?.tagName === "SPAN" &&
          (element.textContent ?? "")
            .replace(/\\s+/g, " ")
            .includes(expectedTimestamp.replace(/\\s+/g, " "))
      );

      expect(timestampMatches.length)
        .toBeGreaterThanOrEqual(states.length);

      if (language === "es") {
        const english =
          require("@/i18n/locales/en.json").studioMessages;

        for (const [, key] of states) {
          if (key) {
            expect(screen.queryByText(english[key]))
              .not.toBeInTheDocument();
          }
        }

        expect(screen.queryByText(english.clientVideoRetention))
          .not.toBeInTheDocument();
      }
    }
  );


  it.each(["en", "es"])("keeps the %s mobile Hub in one compact header row", async language => {
    mockLanguage = language;
    render(<DashboardNew />);
    const header = screen.getByTestId("dashboard-mobile-header");
    const button = within(header).getByTestId("button-my-hub");
    expect(button).toHaveTextContent(language === "es" ? "Centro" : "Hub");
    expect(button).toHaveClass("!flex-nowrap", "whitespace-nowrap", "h-12", "py-1");
    expect(button.parentElement).toHaveClass("!flex-nowrap", "gap-0", "min-[430px]:gap-2");
    expect(button).toHaveClass("px-0", "min-[375px]:px-1", "gap-0.5");
    expect(button.querySelector("span.shrink-0")).toHaveClass("[&>div]:w-6", "min-[375px]:[&>div]:w-8");
    expect(button.querySelector(".h-8.w-8")).toBeInTheDocument();
    expect(header).toHaveClass("grid-cols-[1fr_auto_1fr]", "h-14");
    // JSDOM drops env() declarations; browser geometry verifies the actual inset.
    expect(readFileSync("client/src/pages/DashboardNew.tsx", "utf8")).toContain('paddingTop: "env(safe-area-inset-top, 0px)"');
    await act(async () => {});
  });
  it.each([["en", "Messages"], ["es", "Mensajes"]])("localizes only the %s inbox heading without marking messages read", async (language, heading) => {
    mockLanguage = language;
    render(<DashboardNew />);
    const entry = screen.getByTestId("client-messages-entry");
    await waitFor(() => expect(within(entry).getByRole("heading", { name: heading })).toBeVisible());
    await act(async () => {});
    expect(mockFetch.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });
  it("shows the welcome header immediately, before its image loads, without transparent ancestors", async () => {
    const { container } = render(<DashboardNew />);
    const heading = screen.getByRole("heading", { name: "Welcome back, there!" });
    let ancestor: HTMLElement | null = heading;
    while (ancestor && ancestor !== container) {
      expect(ancestor.style.opacity).not.toBe("0");
      expect(ancestor.style.transform).not.toContain("translateY(20px)");
      ancestor = ancestor.parentElement;
    }
    const image = screen.getByAltText("heroAlt");
    expect(image).toHaveAttribute("loading", "eager");
    expect(image).toHaveAttribute("fetchpriority", "high");
    fireEvent.error(image);
    expect(heading).toBeVisible();
    await act(async () => {});
  });
  it("updates the visible greeting from the current account without waiting for image loading", async () => {
    mockUser = { ...mockUser, nickname: "First member" };
    const view = render(<DashboardNew />);
    expect(screen.getByRole("heading", { name: "Welcome back, First member!" })).toBeVisible();
    mockUser = { ...mockUser, id: "synthetic-second-client", nickname: undefined, firstName: "Second member" };
    view.rerender(<DashboardNew />);
    expect(screen.queryByText("Welcome back, First member!")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Welcome back, Second member!" })).toBeVisible();
    await act(async () => {});
  });
  it("uses distinct approved dashboard accents without recoloring neighboring cards", async () => {
    mockFetch.mockResolvedValue(ok({ messages: [] }));
    await act(async () => { render(<DashboardNew />); });
    expect(screen.getByTestId("client-messages-entry")).toHaveClass("border-[#B49A52]/30");
    expect(screen.getByTestId("client-messages-entry").querySelector("svg")).toHaveClass("text-[#B49A52]");
    expect(screen.getByTestId("macro-calculator")).toHaveClass("border-[#B4CC45]/30");
    expect(screen.getByTestId("macro-calculator").querySelector("svg")).toHaveClass("text-[#B4CC45]");
    expect(screen.getByTestId("card-recipe-scan")).toHaveClass("border-[#CBD5E1]/30");
    expect(screen.getByTestId("card-recipe-scan").querySelector("svg")).toHaveClass("text-[#CBD5E1]");
    expect(screen.getByTestId("card-saved-meals")).toHaveClass("border-rose-500/30");
    expect(screen.getByTestId("card-inspiration")).toHaveClass("border-amber-500/30");
    expect(screen.getByTestId("biometrics")).toHaveClass("border-cyan-500/30");
  });
  it("keeps the orange message indicator when there is an unread message", async () => {
    await act(async () => { render(<DashboardNew />); });
    expect(screen.getByTestId("client-messages-entry")).toHaveClass("border-orange-400");
    expect(screen.getByTestId("client-messages-entry").querySelector("svg")).toHaveClass("text-orange-400");
  });
  it.each(["business", "physician", "trainer", ""])("shows one Messages entry for role %s and opens the full panel directly", async role => {
    mockUser = { ...mockUser, professionalRole: role };
    await openConversation();
    expect(screen.getAllByText("Messages")).toHaveLength(1);
    expect(screen.queryByText("providerMessages")).not.toBeInTheDocument();
    expect(screen.queryByText("clientMessages")).not.toBeInTheDocument();
    expect(screen.queryByText("UNEXPECTED WORKSPACE CHOOSER")).not.toBeInTheDocument();
    expect(screen.getByLabelText("sendVoice")).toBeInTheDocument();
    expect(screen.getByLabelText("Video message")).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
  it.each([503, 403, 422])("keeps the conversation and draft after HTTP %s and permits a successful retry", async status => {
    failStatus = status;
    const input = await openConversation();
    fireEvent.change(input, { target: { value: "Synthetic draft to retain" } });
    fireEvent.click(screen.getByLabelText("Send message"));
    const error = await screen.findByTestId("client-message-send-error");
    expect(error).not.toHaveTextContent("PRIVATE SQL");
    expect(screen.getByText(incoming.body)).toBeInTheDocument();
    expect(input).toHaveValue("Synthetic draft to retain");
    expect(mockNavigate).not.toHaveBeenCalled();
    failStatus = 0;
    fireEvent.click(screen.getByRole("button", { name: "Retry message" }));
    await waitFor(() => expect(input).toHaveValue(""));
    expect(screen.getByText("Synthetic draft to retain")).toBeInTheDocument();
    expect(screen.queryByTestId("client-message-send-error")).not.toBeInTheDocument();
  });
  it("does not erase a newer draft when an earlier send finishes", async () => {
    const input = await openConversation();
    let finish!: (response: unknown) => void;
    const normalFetch = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation((path: string, init?: RequestInit) => path === "/api/client/tablet/message"
      ? new Promise(resolve => { finish = resolve; })
      : normalFetch(path, init));
    fireEvent.change(input, { target: { value: "First draft" } });
    fireEvent.click(screen.getByLabelText("Send message"));
    fireEvent.change(input, { target: { value: "Next draft typed while sending" } });
    await act(async () => finish(ok({ entry: { ...incoming, id: "earlier-reply", sender: "client", body: "First draft" } })));
    expect(input).toHaveValue("Next draft typed while sending");
    expect(screen.getByText("First draft")).toBeInTheDocument();
  });
  it("retains a recorded voice draft after failure and sends it on retry", async () => {
    const originalRecorder = global.MediaRecorder;
    class Recorder {
      static isTypeSupported = () => true;
      state = "inactive";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["synthetic voice"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }
    global.MediaRecorder = Recorder as unknown as typeof MediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: jest.fn() }] }),
    } });
    try {
      await openConversation();
      const normalFetch = mockFetch.getMockImplementation()!;
      mockFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path !== "/api/client/tablet/voice-message") return normalFetch(path, init);
        if (failStatus) return { ok: false, status: 503, json: async () => ({ error: "PRIVATE SQL" }) };
        return ok({ entry: { ...incoming, id: "voice-reply", sender: "client", contentType: "voice", body: "Synthetic voice reply" } });
      });
      fireEvent.click(screen.getByLabelText("sendVoice"));
      fireEvent.click(await screen.findByTitle("stopRecording"));
      expect(screen.getByText(/voiceReady/)).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText("Send voice message"));
      await screen.findByRole("button", { name: "Retry voice message" });
      expect(screen.getByText(incoming.body)).toBeInTheDocument();
      expect(screen.getByText(/voiceReady/)).toBeInTheDocument();
      failStatus = 0;
      fireEvent.click(screen.getByRole("button", { name: "Retry voice message" }));
      await waitFor(() => expect(screen.queryByText(/voiceReady/)).not.toBeInTheDocument());
      expect(screen.getByPlaceholderText("replyCoach")).toBeInTheDocument();
    } finally {
      global.MediaRecorder = originalRecorder;
    }
  });
});


describe("manual studio message translation", () => {
  it.each([
    ["es", "en-US", "Please drink more water today.", "Por favor, bebe más agua hoy."],
    ["en", "es-MX", "Necesito ayuda con mi alimentación.", "I need help with my nutrition."],
  ])(
    "translates into application language %s independently of device language %s",
    async (language, deviceLanguage, original, translated) => {
      mockLanguage = language;
      const deviceSpy = jest.spyOn(window.navigator, "language", "get")
        .mockReturnValue(deviceLanguage);

      const previousImplementation = mockFetch.getMockImplementation();

      mockFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === "/api/client/tablet") {
          return ok({ messages: [{ ...incoming, body: original }] });
        }
        if (path === "/api/translate") {
          return ok({ description: translated });
        }
        return previousImplementation!(path, init);
      });

      try {
        render(<DashboardNew />);
        fireEvent.click(screen.getByTestId("client-messages-entry"));
        await screen.findByText(original);

        const button = screen.getByTitle("translate");
        fireEvent.click(button);

        expect(await screen.findByText(translated)).toBeInTheDocument();

        const requests = () => mockFetch.mock.calls.filter(
          ([path]) => path === "/api/translate"
        );

        expect(requests()).toHaveLength(1);

        const request = JSON.parse(requests()[0][1].body);

        expect(request.targetLanguage).toBe(language);
        expect(request.mode).toBe("messaging");
        expect(request.content.description).toBe(original);

        fireEvent.click(button);

        await waitFor(() => {
          expect(screen.queryByText(translated)).not.toBeInTheDocument();
          expect(screen.getByText(original)).toBeInTheDocument();
        });

        fireEvent.click(button);

        expect(await screen.findByText(translated)).toBeInTheDocument();
        expect(requests()).toHaveLength(1);
      } finally {
        deviceSpy.mockRestore();
      }
    }
  );

  it.each(["en", "es"])(
    "displays a localized error for an invalid translation response in %s",
    async language => {
      mockLanguage = language;
      const previousImplementation = mockFetch.getMockImplementation();

      mockFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === "/api/translate") {
          return ok({ description: "" });
        }
        return previousImplementation!(path, init);
      });

      await openConversation();
      fireEvent.click(screen.getByTitle("translate"));

      const catalog = language === "es"
        ? require("@/i18n/locales/es.json").studioMessages
        : require("@/i18n/locales/en.json").studioMessages;

      expect(await screen.findByText(catalog.translationFailed))
        .toBeInTheDocument();

      expect(screen.getByText(incoming.body)).toBeInTheDocument();
    }
  );
});
