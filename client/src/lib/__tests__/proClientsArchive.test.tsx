/** @jest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import ProClients from "@/pages/pro/ProClients";

const mockApi = jest.fn();
let mockClients: any[] = [];
let mockConnected = true;
jest.mock("@/lib/apiRequest", () => ({ apiRequest: (...args: any[]) => mockApi(...args) }));
jest.mock("@/lib/resolveApiBase", () => ({ apiUrl: (p: string) => p }));
jest.mock("@/lib/auth", () => ({ getAuthHeaders: () => ({}) }));
jest.mock("@/lib/proData", () => ({ proStore: {
  listClients: () => mockClients,
  saveClients: (next: any[]) => { mockClients = next; },
  upsertClient: (c: any) => { mockClients = [...mockClients.filter(x => x.id !== c.id), c]; },
  getClient: (id: string) => mockClients.find(c => c.id === id),
  getTargets: () => ({}), isClientTombstoned: () => true,
} }));
jest.mock("wouter", () => ({ useLocation: () => ["/", jest.fn()] }));
jest.mock("react-i18next", () => { const t = (key: string) => key; return { useTranslation: () => ({ t }) }; });
jest.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
jest.mock("@/components/layout/MobileHeaderGuard", () => ({ __esModule: true, default: ({ children }: any) => <>{children}</> }));
jest.mock("@/components/walkthrough/WalkthroughControls", () => ({ WalkthroughPageButton: () => null }));
jest.mock("@/components/pro/PendingActivationQueue", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/pro/CheckInAlertPreferences", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/pro/CheckInOverviewPanel", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/pro/ProClientFolderModal", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ui/universal-modal", () => ({ InformationModal: () => null }));

const archivePath = "/api/studios/s1/clients/client-1/archive";
let archiveFails = false;
beforeEach(() => {
  mockClients = [];
  mockConnected = true;
  archiveFails = false;
  mockApi.mockReset().mockImplementation(async (path: string) => {
    if (path === archivePath) {
      if (archiveFails) throw new Error("500");
      mockConnected = false;
      return { success: true };
    }
    if (path.includes("/clients/archived")) {
      return { engagements: mockConnected ? [] : [{ id: "e1", clientName: "Test Person", assignedBuilder: null, endedAt: "2026-12-01T00:00:00Z" }] };
    }
    return {};
  });
  (global as any).fetch = jest.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes("my-studio") ? { studio: { id: "s1" } }
      : url.includes("/clients?") ? { clients: mockConnected ? [{ id: "m1", clientUserId: "client-1", name: "Test Person" }] : [] }
      : { clients: [], totalUnread: 0 },
  }));
});
afterEach(cleanup);

async function confirmArchive() {
  fireEvent.click(await screen.findByRole("button", { name: /clients.archive$/ }));
  fireEvent.click(screen.getByText("clients.archiveConfirm"));
}

test.each(["trainer", "clinician"] as const)("%s: a failed archive keeps the client and says so", async workspace => {
  archiveFails = true;
  render(<ProClients workspace={workspace} />);
  await confirmArchive();
  expect(await screen.findByText("clients.archiveFailed")).toBeInTheDocument();
  expect(screen.queryByText("clients.archiveSuccess")).not.toBeInTheDocument();
  expect(screen.getByText("Test Person")).toBeInTheDocument();
});

test.each(["trainer", "clinician"] as const)("%s: success follows the server, and the archive stays listed after reload", async workspace => {
  render(<ProClients workspace={workspace} />);
  await confirmArchive();
  expect(await screen.findByText("clients.archiveSuccess")).toBeInTheDocument();
  expect(screen.queryByText("Test Person")).not.toBeInTheDocument();
  cleanup();
  render(<ProClients workspace={workspace} />);
  fireEvent.click(screen.getByText("clients.showArchived"));
  expect(await screen.findByText("Test Person")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /restore|clients.open|clients.archive$/i })).not.toBeInTheDocument();
  await waitFor(() => expect(mockApi.mock.calls.filter(c => c[0] === archivePath)).toHaveLength(1));
});
