/** @jest-environment jsdom */

import React from "react";
import { act, render, screen, fireEvent, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom";
import { ReleaseBannerMount } from "@/components/ReleaseBannerMount";
import { HubControlIcon } from "@/components/icons/HubControlIcon";
import { UpdateBanner } from "@/components/UpdateBanner";
import { useReleaseNotice } from "@/hooks/useReleaseNotice";
import {
  acknowledgeRelease,
  isReleaseAcknowledged,
  isReleaseDeferred
} from "@/lib/releaseVersion";

let mockUser: { id: string } | null;
let mockLoading: boolean;
let mockLocation: string;
let mockHasUpdate: boolean;
let mockReleaseId: string;
let mockNotes: string[];
let mockNative: boolean;

jest.mock("wouter", () => ({
  useLocation: () => [mockLocation, jest.fn()]
}));

jest.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => mockNative }
}));

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser, loading: mockLoading })
}));

jest.mock("@/contexts/UpdateContext", () => ({
  useUpdateState: () => ({
    hasUpdate: mockHasUpdate,
    releaseId: mockReleaseId,
    releaseNotes: mockNotes
  })
}));

jest.mock("@/i18n/useConsumerCopy", () => ({
  useConsumerCopy: () => ({ t: (key: string) => key })
}));

function HubNotice() {
  const notice = useReleaseNotice(mockUser?.id);

  return (
    <UpdateBanner
      show={notice.pending}
      releaseId={notice.releaseId}
      releaseNotes={notice.releaseNotes}
      accountId={mockUser?.id}
      inline
    />
  );
}

function App({ hubOpen = false }: { hubOpen?: boolean }) {
  return (
    <>
      <ReleaseBannerMount />
      <HubControlIcon accountId={mockUser?.id} />
      {hubOpen && <HubNotice />}
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  mockUser = { id: "account-a" };
  mockLoading = false;
  mockLocation = "/dashboard";
  mockHasUpdate = false;
  mockReleaseId = "2026-12-23-2";
  mockNotes = ["Faster dashboard loading."];
  mockNative = false;
});

afterEach(cleanup);

test("latest build shows unread announcement and Hub indicator", () => {
  render(<App />);
  expect(screen.getByRole("button", { name: "Got it" })).toBeInTheDocument();
  expect(screen.getByTestId("hub-release-indicator")).toBeInTheDocument();
});

test("Later hides banner without acknowledging or clearing Hub indicator", () => {
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Later" }));

  expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
  expect(screen.getByTestId("hub-release-indicator")).toBeInTheDocument();
  expect(isReleaseAcknowledged(mockReleaseId, "account-a")).toBe(false);
});

test("deferred release stays in Hub without another floating reminder", () => {
  const view = render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Later" }));

  mockUser = null;
  mockLocation = "/login";
  view.rerender(<App />);

  mockUser = { id: "account-a" };
  mockLocation = "/dashboard";
  view.rerender(<App />);

  expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
  expect(screen.getByTestId("hub-release-indicator")).toBeInTheDocument();
  expect(isReleaseDeferred(mockReleaseId, "account-a")).toBe(true);

  view.unmount();
  render(<App hubOpen />);

  expect(screen.getByRole("button", { name: "Got it" })).toBeInTheDocument();
  expect(screen.getByTestId("hub-release-indicator")).toBeInTheDocument();
});

test("Hub acknowledgement clears the indicator on an up-to-date build", () => {
  const view = render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Later" }));
  view.rerender(<App hubOpen />);

  fireEvent.click(screen.getByRole("button", { name: "Got it" }));

  expect(screen.queryByTestId("hub-release-indicator")).toBeNull();
  expect(isReleaseAcknowledged(mockReleaseId, "account-a")).toBe(true);

  view.unmount();
  render(<App />);
  expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
});

test("acknowledging an announcement does not require a software refresh", () => {
  mockHasUpdate = true;

  const view = render(<App />);

  expect(screen.queryByRole("button", { name: "Refresh now" })).toBeNull();
  expect(screen.getByRole("button", { name: "Got it" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Later" }));
  view.rerender(<App hubOpen />);

  fireEvent.click(screen.getByRole("button", { name: "Got it" }));

  expect(screen.queryByTestId("hub-release-indicator")).toBeNull();
  expect(isReleaseAcknowledged(mockReleaseId, "account-a")).toBe(true);
});

test("acknowledgement is specific to account and release", () => {
  const view = render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));

  mockUser = { id: "account-b" };
  view.rerender(<App />);
  expect(screen.getByTestId("hub-release-indicator")).toBeInTheDocument();

  mockUser = { id: "account-a" };
  mockReleaseId = "2026-12-23-3";
  view.rerender(<App />);
  expect(screen.getByTestId("hub-release-indicator")).toBeInTheDocument();
});

test("suppresses floating banner during authentication", () => {
  mockLocation = "/login";
  mockHasUpdate = true;

  const view = render(<App />);
  expect(screen.queryByRole("button", { name: "Later" })).toBeNull();

  mockLocation = "/dashboard";
  mockLoading = true;
  view.rerender(<App />);
  expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
});

test("empty release never creates an indicator or banner", () => {
  mockNotes = [];
  render(<App />);
  expect(screen.queryByTestId("hub-release-indicator")).toBeNull();
  expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
});

test("native release announcement does not claim to install a native update", () => {
  mockNative = true;
  mockHasUpdate = true;
  render(<App />);

  expect(screen.queryByRole("button", { name: "Refresh now" })).toBeNull();
  expect(screen.getByRole("button", { name: "Got it" })).toBeInTheDocument();
});


test("postponing one release never suppresses another release or account", () => {
  const view = render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Later" }));

  mockUser = { id: "account-b" };
  view.rerender(<App />);
  expect(screen.getByRole("button", { name: "Later" })).toBeInTheDocument();

  mockUser = { id: "account-a" };
  mockReleaseId = "2026-12-23-3";
  view.rerender(<App />);
  expect(screen.getByRole("button", { name: "Later" })).toBeInTheDocument();
});
