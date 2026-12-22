/** @jest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import StudioCareTeam from "@/components/pro/StudioCareTeam";
import ProClients from "@/pages/pro/ProClients";
import DevelopmentPatientFolder from "@/components/pro/DevelopmentPatientFolder";
import { createDevelopmentCareTeamAdapter, createDevelopmentRosterAdapter } from "@/lib/developmentStudioAdapters";
import { initialDevelopmentDashboard } from "@shared/developmentStudio";

const mockCalls: string[] = [];
let mockDashboard: any;
const mockApi = jest.fn(async (path: string, init?: any): Promise<any> => {
  mockCalls.push(path);
  if (path.endsWith("/invitation")) return { invitation: init ? { state: "pending", code: "DM-TEST" } : null };
  if (path.endsWith("/invitation/accept")) return { invitation: { state: "accepted", code: "DM-TEST" } };
  if (path.endsWith("/development-dashboard")) {
    if (init?.method === "PUT") mockDashboard = JSON.parse(init.body).dashboard;
    return { revision: 1, dashboard: mockDashboard };
  }
  if (path.endsWith("/messages")) return { messages: [{ id: "m1", author: "Synthetic patient", text: "Demo message" }] };
  if (path.startsWith("/api/demo-professional/")) return { id: "p1", label: "Synthetic Patient 001", scenario: "Fictional", glucose: [] };
  return { members: [], studio: null, clients: [] };
});
jest.mock("@/lib/queryClient", () => ({ apiRequest: (p: string, i?: any) => mockApi(p, i) }));
jest.mock("@/lib/apiRequest", () => ({ apiRequest: (p: string, i?: any) => mockApi(p, i) }));
jest.mock("@/lib/resolveApiBase", () => ({ apiUrl: (p: string) => p }));
jest.mock("@/lib/auth", () => ({ getAuthHeaders: () => ({}) }));
jest.mock("@/lib/proData", () => ({ proStore: {
  listClients: () => [], getTargets: () => ({}), getClient: () => undefined,
  saveClients: () => {}, upsertClient: () => {}, isClientTombstoned: () => false,
} }));
jest.mock("wouter", () => ({ useLocation: () => ["/", jest.fn()] }));
jest.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t, i18n: { language: "en", resolvedLanguage: "en" } }), initReactI18next: { type: "3rdParty", init: () => {} } };
});
jest.mock("@/i18n/useConsumerCopy", () => ({ useConsumerCopy: () => ({ t: (s: string) => s }) }));
jest.mock("@/contexts/AuthContext", () => {
  const user = { id: "u1", professionalRole: "physician", role: "client" };
  return { useAuth: () => ({ user }) };
});
jest.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
jest.mock("@/hooks/use-toast", () => { const toast = jest.fn(); return { useToast: () => ({ toast }) }; });
jest.mock("@/lib/workspaceAvailability", () => ({
  fetchWorkspaceAvailability: async () => ({ studio: { available: true, readiness: "ready" } }),
}));
jest.mock("@/components/layout/MobileHeaderGuard", () => ({ __esModule: true, default: ({ children }: any) => <>{children}</> }));
jest.mock("@/components/walkthrough/WalkthroughControls", () => ({ WalkthroughPageButton: () => <button>How to use</button> }));
jest.mock("@/components/pro/ProfessionalIntroOverlay", () => ({ ProfessionalIntroOverlay: () => null }));

const patients = [{ id: "p1", label: "Synthetic Patient 001", scenario: "Fictional" }];
let liveFetch: jest.Mock;
beforeEach(() => {
  mockCalls.length = 0;
  mockDashboard = initialDevelopmentDashboard();
  sessionStorage.clear();
  liveFetch = jest.fn(async () => ({ ok: true, json: async () => ({ studio: null, clients: [], schedules: [] }) }));
  (global as any).fetch = liveFetch;
});
afterEach(cleanup);

const onlySynthetic = () => {
  expect(liveFetch).not.toHaveBeenCalled();
  expect(mockCalls.filter(path => !path.startsWith("/api/demo-professional/"))).toEqual([]);
};
const careTeamShape = () => ({
  headings: screen.getAllByRole("heading").map(h => h.textContent).slice(1),
  buttons: screen.getAllByRole("button").map(b => b.textContent),
});

describe("Care Team", () => {
  test("Trainer, live Physician and Development Physician show the same sections and controls", async () => {
    render(<StudioCareTeam workspace="trainer" />);
    const trainer = careTeamShape();
    cleanup();
    render(<StudioCareTeam workspace="clinician" />);
    expect(careTeamShape()).toEqual(trainer);
    cleanup();
    mockCalls.length = 0;
    render(<StudioCareTeam workspace="clinician" adapter={createDevelopmentCareTeamAdapter("w1", patients)} />);
    expect(careTeamShape()).toEqual(trainer);
    for (const key of ["platform.explore", "availability.title", "studio.activeClients", "studio.portalButton", "invite.title"]) {
      expect(screen.getByText(`trainerCareTeam.${key}`)).toBeInTheDocument();
    }
    onlySynthetic();
  });

  test("Development invitation uses only the isolated endpoints; unsupported actions say so", async () => {
    render(<StudioCareTeam workspace="clinician" adapter={createDevelopmentCareTeamAdapter("w1", patients)} />);
    const email = screen.getByTestId("input-invite-email");
    fireEvent.change(email, { target: { value: "real.person@example.com" } });
    fireEvent.click(screen.getByTestId("button-send-invite"));
    expect(await screen.findByText(/Nothing was sent/)).toBeInTheDocument();
    expect(mockCalls).toEqual([]);
    fireEvent.change(email, { target: { value: "test-patient-1@synthetic.invalid" } });
    fireEvent.click(screen.getByTestId("button-send-invite"));
    expect(await screen.findByText(/No email was sent/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("trainerCareTeam.availability.away"));
    expect(await screen.findByText(/Saving availability is not available/)).toBeInTheDocument();
    onlySynthetic();
  });
});

const roster = () => createDevelopmentRosterAdapter({ workspaceId: "w1", patients, dashboards: true, messages: true });
const expectRosterControls = () => {
  for (const name of [/Upcoming Check-ins/, /clients.showArchived/, /Alerts/, /How to use/]) {
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  }
};

describe("Client roster", () => {
  test("Trainer and Development Physician share controls and cards", async () => {
    render(<QueryClientProvider client={new QueryClient()}><ProClients workspace="trainer" /></QueryClientProvider>);
    await waitFor(() => expectRosterControls());
    cleanup();
    liveFetch.mockClear();
    mockCalls.length = 0;
    mockDashboard.assignedBuilder = "diabetic";
    render(<ProClients workspace="clinician" adapter={roster()} />);
    expect(await screen.findByText("Synthetic Patient 001")).toBeInTheDocument();
    await waitFor(() => expectRosterControls());
    expect(screen.getByRole("button", { name: /clients.archive$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /clients.open/ })).toHaveTextContent("(1)");
    expect(screen.getByText("Diabetic")).toBeInTheDocument();
    expect(screen.getByText("clients.unreadMessage")).toBeInTheDocument();
    onlySynthetic();
  });

  test("Development archive persists, is listed, and offers no restore", async () => {
    render(<ProClients workspace="clinician" adapter={roster()} />);
    fireEvent.click(await screen.findByRole("button", { name: /clients.archive$/ }));
    fireEvent.click(screen.getByText("clients.archiveConfirm"));
    await waitFor(() => expect(mockDashboard.archived).toBe(true));
    fireEvent.click(screen.getByText("clients.showArchived"));
    expect(await screen.findByText("clients.archivedRecord")).toBeInTheDocument();
    for (const name of [/restore/i, /clients.open/]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    onlySynthetic();
  });
});

describe("Client Folder", () => {
  test("Development folder shows the shared read-only panels without any live request", async () => {
    Element.prototype.scrollIntoView = jest.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DevelopmentPatientFolder workspaceId="w1" patient={patients[0]} onClose={() => {}} navigate={() => {}} />
      </QueryClientProvider>,
    );
    for (const text of ["Active Macro Targets", "Today's Logged vs Target", "Program Adjustments",
      "No weight data logged by client", "Blood Glucose", "No lab data on file",
      "Not available in the Development test workspace"]) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByText("Current Nutrition Strategy")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByTitle("studioMessages.deleteForMe")[0]);
    expect(await screen.findByText(/Nothing was deleted/)).toBeInTheDocument();
    onlySynthetic();
  });
});
