/** @jest-environment jsdom */
import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { WorkspaceChooser } from "@/components/WorkspaceChooser";

const mockDiscovery = jest.fn();
const mockNavigate = jest.fn();
const mockFetch = jest.fn();
const originalFetch = global.fetch;

jest.mock("wouter", () => ({
  useLocation: () => ["/welcome", mockNavigate],
}));

jest.mock("@/lib/auth", () => ({
  getCurrentUser: () => null,
  getAuthHeaders: () => ({}),
}));

jest.mock("@/lib/workspaceAvailability", () => ({
  fetchWorkspaceAvailability: () => mockDiscovery(),
}));

jest.mock("framer-motion", () => ({
  motion: {
    div: ({ initial, animate, exit, transition, children, ...props }: any) =>
      <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => children,
}));

const privateDiagnostic = "PRIVATE_FIXTURE_DIAGNOSTIC";

function fixture() {
  return {
    personal: {
      available: true,
      destination: "/dashboard",
    },
    studio: {
      available: true,
      kind: "clinic",
      name: "Fixture Clinic",
      destination: "/pro-portal",
      readiness: "professional_setup_required",
    },
    organization: {
      available: true,
      destination: "/business-dashboard",
      organizations: [{
        id: "fixture-org",
        name: "Fixture Organization",
        role: "owner",
        locations: [{
          id: "fixture-location",
          name: "Fixture Location",
          role: "owner",
          isDefault: true,
        }],
      }],
    },
  };
}

beforeEach(() => {
  mockDiscovery.mockReset();
  mockNavigate.mockReset();
  mockFetch.mockReset();
  mockFetch.mockImplementation(() => {
    throw new Error("Unexpected network request");
  });
  global.fetch = mockFetch as any;
});

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
});

describe.each(["en", "es"])(
  "%s Workspace Chooser restrictions",
  language => {
    beforeEach(async () => {
      await i18n.changeLanguage(language);
    });

    const translated = (key: string) =>
      i18n.getFixedT(language)(key);

    test.each([
      "PHYSICIAN_AUTHORITY_UNVERIFIED",
      "DEVELOPMENT_DEMO_RESTRICTED",
      "DEVELOPMENT_METADATA_ONLY",
      "UNKNOWN_FIXTURE_RESTRICTION",
    ])("localizes restriction %s without exposing diagnostics", async code => {
      const availability = fixture();
      const restriction = {
        code,
        message: privateDiagnostic,
      };

      mockDiscovery.mockResolvedValue({
        ...availability,
        studio: {
          ...availability.studio,
          restriction,
        },
      });

      render(<WorkspaceChooser />);

      const key = code === "UNKNOWN_FIXTURE_RESTRICTION"
        ? "unknown"
        : code;

      const expected = translated(
        "workspaceChooser.restrictions." + key,
      );

      expect(expected).not.toBe(
        "workspaceChooser.restrictions." + key,
      );

      expect(await screen.findByText(expected)).toBeVisible();
      expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument();
      expect(screen.getByText(/Fixture Clinic/)).toBeVisible();
      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    test("metadata-only organization navigation never posts workspace selection", async () => {
      const availability = fixture();

      mockDiscovery.mockResolvedValue({
        ...availability,
        organization: {
          ...availability.organization,
          destination: "/business-organizations",
        },
        restriction: {
          code: "DEVELOPMENT_METADATA_ONLY",
          message: privateDiagnostic,
        },
      });

      const onSelected = jest.fn();
      render(<WorkspaceChooser onSelected={onSelected} />);

      expect(await screen.findByText(translated(
        "workspaceChooser.restrictions.DEVELOPMENT_METADATA_ONLY",
      ))).toBeVisible();

      const name = await screen.findByText("Fixture Organization");
      const button = name.closest("button");

      expect(button).not.toBeNull();
      fireEvent.click(button!);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith("/business-organizations");
      expect(onSelected).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument();
    });

    test.each([403, 500])(
      "selection rejection %s uses localized copy and prevents navigation",
      async status => {
        mockDiscovery.mockResolvedValue(fixture());
        mockFetch.mockResolvedValue({
          ok: false,
          status,
          json: async () => ({ error: privateDiagnostic }),
        });

        const onSelected = jest.fn();
        render(<WorkspaceChooser onSelected={onSelected} />);

        const name = await screen.findByText("Fixture Organization");
        const button = name.closest("button");

        expect(button).not.toBeNull();
        fireEvent.click(button!);

        expect(await screen.findByRole("alert")).toHaveTextContent(
          translated("workspaceChooser.selectionFailed"),
        );

        expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument();
        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(onSelected).not.toHaveBeenCalled();
        await waitFor(() => expect(button).toBeEnabled());
      },
    );

    test("network failure remains localized and prevents navigation", async () => {
      mockDiscovery.mockResolvedValue(fixture());
      mockFetch.mockRejectedValue(new Error(privateDiagnostic));

      const onSelected = jest.fn();
      render(<WorkspaceChooser onSelected={onSelected} />);

      const name = await screen.findByText("Fixture Organization");
      const button = name.closest("button");

      expect(button).not.toBeNull();
      fireEvent.click(button!);

      expect(await screen.findByRole("alert")).toHaveTextContent(
        translated("workspaceChooser.selectionFailed"),
      );

      expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(onSelected).not.toHaveBeenCalled();
      await waitFor(() => expect(button).toBeEnabled());
    });

    test("successful single-location selection preserves exact workspace identity", async () => {
      mockDiscovery.mockResolvedValue(fixture());
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });

      const onSelected = jest.fn();
      render(<WorkspaceChooser onSelected={onSelected} />);

      const name = await screen.findByText("Fixture Organization");
      const button = name.closest("button");

      expect(button).not.toBeNull();
      fireEvent.click(button!);

      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalledWith("/business-dashboard");
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        "/api/business/workspace/select",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
          body: JSON.stringify({
            organizationId: "fixture-org",
            locationId: "fixture-location",
          }),
        }),
      );

      expect(onSelected).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  },
);


describe("Additional workspace restriction safeguards", () => {
  test.each(["en", "es"])(
    "metadata restriction independently prevents selection POST in %s",
    async language => {
      await i18n.changeLanguage(language);

      const availability = fixture();

      mockDiscovery.mockResolvedValue({
        ...availability,
        restriction: {
          code: "DEVELOPMENT_METADATA_ONLY",
          message: privateDiagnostic,
        },
      });

      const onSelected = jest.fn();
      render(<WorkspaceChooser onSelected={onSelected} />);

      const name = await screen.findByText("Fixture Organization");
      const button = name.closest("button");

      expect(button).not.toBeNull();
      expect(availability.organization.destination).toBe("/business-dashboard");
      expect(availability.organization.organizations).toHaveLength(1);
      expect(availability.organization.organizations[0].locations).toHaveLength(1);

      fireEvent.click(button!);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith("/business-dashboard");
      expect(onSelected).toHaveBeenCalledTimes(1);
    },
  );

  test.each(["en", "es"])(
    "simultaneous workspace and clinic restrictions remain localized in %s",
    async language => {
      await i18n.changeLanguage(language);

      const availability = fixture();

      mockDiscovery.mockResolvedValue({
        ...availability,
        restriction: {
          code: "DEVELOPMENT_METADATA_ONLY",
          message: privateDiagnostic,
        },
        studio: {
          ...availability.studio,
          restriction: {
            code: "PHYSICIAN_AUTHORITY_UNVERIFIED",
            message: privateDiagnostic,
          },
        },
      });

      render(<WorkspaceChooser />);

      const translate = i18n.getFixedT(language);

      expect(await screen.findByText(translate(
        "workspaceChooser.restrictions.DEVELOPMENT_METADATA_ONLY",
      ))).toBeVisible();

      expect(screen.getByText(translate(
        "workspaceChooser.restrictions.PHYSICIAN_AUTHORITY_UNVERIFIED",
      ))).toBeVisible();

      expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument();
      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  test("open chooser updates restriction copy when language changes", async () => {
    await i18n.changeLanguage("en");

    const availability = fixture();

    mockDiscovery.mockResolvedValue({
      ...availability,
      restriction: {
        code: "DEVELOPMENT_METADATA_ONLY",
        message: privateDiagnostic,
      },
    });

    render(<WorkspaceChooser />);

    const key = "workspaceChooser.restrictions.DEVELOPMENT_METADATA_ONLY";
    const english = i18n.getFixedT("en")(key);
    const spanish = i18n.getFixedT("es")(key);

    expect(english).not.toBe(spanish);
    expect(await screen.findByText(english)).toBeVisible();

    await act(async () => {
      await i18n.changeLanguage("es");
    });

    expect(await screen.findByText(spanish)).toBeVisible();
    expect(screen.queryByText(english)).not.toBeInTheDocument();
    expect(screen.getByText("Fixture Organization")).toBeVisible();
    expect(mockDiscovery).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
