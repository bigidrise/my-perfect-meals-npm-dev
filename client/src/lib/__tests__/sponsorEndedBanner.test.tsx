/** @jest-environment jsdom */
import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { SponsorEndedBanner } from "@/components/SponsorEndedBanner";

const mockNavigate = jest.fn();
const mockFetch = jest.fn();
const mockAuth = jest.fn();
const originalFetch = global.fetch;

jest.mock("wouter", () => ({
  useLocation: () => ["/more", mockNavigate],
}));

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuth(),
}));

jest.mock("@/lib/auth", () => ({
  getAuthHeaders: () => ({
    Authorization: "Bearer synthetic-fixture",
  }),
}));

jest.mock("@/lib/resolveApiBase", () => ({
  apiUrl: (path: string) => path,
}));

const businessName = "UNCHANGED Fixture Organization";

function fixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "synthetic-sponsor-user",
    isProCare: false,
    procareTrainingCompleted: false,
    attestedAt: null,
    recentlyRemovedFromBusiness: {
      businessId: "synthetic-organization",
      businessName,
      removedAt: "2026-12-01T00:00:00Z",
    },
    ...overrides,
  };
}

function expectDismissalRequest() {
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockFetch).toHaveBeenCalledWith(
    "/api/business/removal-notice/dismiss",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer synthetic-fixture",
        "Content-Type": "application/json",
      },
      credentials: "include",
    },
  );
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockFetch.mockReset();
  mockAuth.mockReset();

  mockAuth.mockReturnValue({ user: fixture() });
  mockFetch.mockResolvedValue({ ok: true, status: 200 });
  global.fetch = mockFetch as any;
});

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
});

describe.each(["en", "es"])(
  "%s SponsorEndedBanner",
  language => {
    beforeEach(async () => {
      await i18n.changeLanguage(language);
    });

    const t = (key: string) => i18n.getFixedT(language)(key);

    const heading = () => language === "es"
      ? `Tu acceso patrocinado por ${businessName} ha terminado`
      : `Your ${businessName}-sponsored access has ended`;

    const closeLabel = () => language === "es" ? "Cerrar" : "Close";

    test("renders localized notice and preserves organization identity", () => {
      render(<SponsorEndedBanner />);

      expect(screen.getByText(heading())).toBeVisible();
      expect(screen.getByText(t("sponsorEnded.accessEndedBody"))).toBeVisible();

      for (const key of [
        "startOwnPractice",
        "continueAsClient",
        "continueWithFree",
        "joinAnotherOrg",
      ]) {
        expect(screen.getByText(t("sponsorEnded." + key))).toBeVisible();
      }

      for (const key of [
        "launchProCare",
        "continueAsClientDesc",
        "continueWithFreeDesc",
        "joinAnotherOrgDesc",
      ]) {
        const description = screen.getByText(t("sponsorEnded." + key));
        expect(description).toBeVisible();
        expect(description).not.toHaveClass("truncate");
        expect(description).toHaveClass("break-words");
      }

      const close = screen.getByRole("button", { name: closeLabel() });
      expect(close).toHaveAttribute("type", "button");
      expect(close).toHaveClass("min-h-11", "min-w-11");

      expect(screen.getAllByRole("button")).toHaveLength(5);

      for (const button of screen.getAllByRole("button")) {
        expect(button).toHaveAttribute("type", "button");
        expect(button).toHaveClass("focus-visible:outline");
      }

      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    test("close dismisses the notice without navigation", () => {
      render(<SponsorEndedBanner />);
      fireEvent.click(screen.getByRole("button", { name: closeLabel() }));

      expect(screen.queryByText(heading())).not.toBeInTheDocument();
      expectDismissalRequest();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    test.each([
      {
        flags: {},
        description: "launchProCare",
        destination: "/pro-portal",
      },
      {
        flags: {
          isProCare: true,
          procareTrainingCompleted: true,
          attestedAt: "2026-11-01T00:00:00Z",
        },
        description: "openStudio",
        destination: "/pro-portal",
      },
      {
        flags: {
          isProCare: true,
          procareTrainingCompleted: true,
          attestedAt: null,
        },
        description: "completeVerification",
        destination: "/pro-portal",
      },
      {
        flags: {
          isProCare: true,
          procareTrainingCompleted: false,
        },
        description: "continueTraining",
        destination: "/learning",
      },
    ])("preserves professional route $description", ({
      flags, description, destination,
    }) => {
      mockAuth.mockReturnValue({ user: fixture(flags) });
      render(<SponsorEndedBanner />);

      expect(screen.getByText(t("sponsorEnded." + description))).toBeVisible();

      fireEvent.click(screen.getByText(t("sponsorEnded.startOwnPractice")));

      expectDismissalRequest();
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith(destination);
      expect(screen.queryByText(heading())).not.toBeInTheDocument();
    });

    test.each([
      ["continueAsClient", "continueAsClientDesc"],
      ["continueWithFree", "continueWithFreeDesc"],
      ["joinAnotherOrg", "joinAnotherOrgDesc"],
    ])("preserves existing continuation action %s", (label, description) => {
      render(<SponsorEndedBanner />);

      expect(screen.getByText(t("sponsorEnded." + description))).toBeVisible();
      fireEvent.click(screen.getByText(t("sponsorEnded." + label)));

      expectDismissalRequest();
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith("/home");
      expect(screen.queryByText(heading())).not.toBeInTheDocument();
    });

    test.each(["no-user", "no-notice"])(
      "does not render or dismiss without a notice: %s",
      condition => {
        mockAuth.mockReturnValue({
          user: condition === "no-user"
            ? null
            : fixture({ recentlyRemovedFromBusiness: null }),
        });

        render(<SponsorEndedBanner />);

        expect(screen.queryByRole("button")).not.toBeInTheDocument();
        expect(mockFetch).not.toHaveBeenCalled();
        expect(mockNavigate).not.toHaveBeenCalled();
      },
    );

    test.each(["http-error", "network-error"])(
      "documents existing local dismissal behavior on %s",
      async condition => {
        if (condition === "http-error") {
          mockFetch.mockResolvedValue({ ok: false, status: 500 });
        } else {
          mockFetch.mockRejectedValue(new Error("Synthetic network failure"));
        }

        render(<SponsorEndedBanner />);

        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: closeLabel() }));
        });

        expectDismissalRequest();
        expect(screen.queryByText(heading())).not.toBeInTheDocument();
        expect(mockNavigate).not.toHaveBeenCalled();
      },
    );
  },
);

test("updates mounted banner language without dismissing or navigating", async () => {
  await i18n.changeLanguage("en");

  render(<SponsorEndedBanner />);

  expect(screen.getByText(
    `Your ${businessName}-sponsored access has ended`,
  )).toBeVisible();

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(screen.getByText(
    `Tu acceso patrocinado por ${businessName} ha terminado`,
  )).toBeVisible();

  expect(screen.getByRole("button", { name: "Cerrar" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();

  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});
