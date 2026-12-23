/**
 * @jest-environment jsdom
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import OrganizationHub from "../client/src/pages/OrganizationHub";

jest.mock("@/i18n/useConsumerCopy", () => ({ useConsumerCopy: () => ({ t: (key: string) => key }) }));
jest.mock("wouter", () => ({ useLocation: () => ["/business-organizations", jest.fn()] }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
jest.mock("@/hooks/useOrganizationQuickStart", () => ({
  useOrganizationQuickStart: () => ({ open: jest.fn(), close: jest.fn(), isOpen: false }),
  readOrganizationQuickStartJourney: jest.fn(),
  clearOrganizationQuickStartJourney: jest.fn(),
}));
jest.mock("@/lib/auth", () => ({ getAuthHeaders: () => ({}) }));
jest.mock("@/lib/businessDashboardCache", () => ({
  noteWorkspaceSelected: jest.fn(),
  prefetchBusinessDashboard: jest.fn(),
  preloadBusinessDashboardChunk: jest.fn(),
  readOrganizationHubSnapshot: () => null,
  writeOrganizationHubSnapshot: jest.fn(),
}));
jest.mock("@/components/OrganizationAccessCard", () => ({ OrganizationAccessCard: () => null }));
jest.mock("@/components/business/OrganizationQuickStartModal", () => ({ OrganizationQuickStartModal: () => null }));
jest.mock("@/components/ui/card", () => ({
  Card: ({ children }: any) => <div>{children}</div>,
  CardContent: ({ children }: any) => <div>{children}</div>,
}));
jest.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <button>{children}</button>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onSelect }: any) => <button data-archive onClick={onSelect}>{children}</button>,
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

async function render(archive: unknown) {
  const organizations = [{ id: "o1", name: "Clinic", role: "admin", locations: [{ id: "l1", name: "Main", role: "admin" }] }];
  const fetchMock = jest.fn(async (url: string) => ({
    ok: true,
    json: async () => url.endsWith("/options") ? { organizations } : url.endsWith("/archived") ? archive : {},
  }));
  (globalThis as any).fetch = fetchMock;
  const host = document.createElement("div");
  await act(async () => { createRoot(host).render(<OrganizationHub />); });
  return { host, fetchMock };
}

it("moves an organization to the archived section and restores it", async () => {
  const { host, fetchMock } = await render({ available: true, organizationIds: [] });
  expect(host.querySelector("details")).toBeNull();

  await act(async () => { host.querySelector<HTMLButtonElement>("[data-archive]")!.click(); });
  expect(fetchMock).toHaveBeenCalledWith("/api/business/workspace/organizations/o1/archive", expect.anything());
  expect(host.querySelector("details")!.textContent).toContain("Clinic");
  expect(host.querySelector("[data-archive]")).toBeNull();

  const restore = Array.from(host.querySelectorAll("button"))
    .find((button) => button.textContent === "organizationHub.restore")!;
  await act(async () => { restore.click(); });
  expect(fetchMock).toHaveBeenCalledWith("/api/business/workspace/organizations/o1/restore", expect.anything());
  expect(host.querySelector("details")).toBeNull();
});

it("keeps the list and offers no archive control while archiving is unavailable", async () => {
  const { host } = await render({ available: false, organizationIds: [] });
  expect(host.textContent).toContain("Clinic");
  expect(host.querySelector("[data-archive]")).toBeNull();
});
