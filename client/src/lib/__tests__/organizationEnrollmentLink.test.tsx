/** @jest-environment jsdom */
import React from "react";
import {
  act, cleanup, fireEvent, render, screen, waitFor
} from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import QRCode from "qrcode";
import OrganizationInvitationsAccess from "@/components/business/OrganizationInvitationsAccess";

const mockToast = jest.fn();
const mockFetch = jest.fn();
const mockCopy = jest.fn();

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

jest.mock("@/lib/auth", () => ({
  getAuthHeaders: () => ({}),
}));

jest.mock("qrcode", () => ({
  __esModule: true,
  default: { toDataURL: jest.fn() },
}));

const mockQr = QRCode.toDataURL as jest.Mock;
const originalFetch = global.fetch;
const originalClipboard = Object.getOwnPropertyDescriptor(
  navigator, "clipboard"
);

const props = {
  businessId: "test-organization-a",
  businessName: "Synthetic Test Clinic",
  pilot: {
    id: "test-pilot-a",
    professionalCapacity: 5,
    clientCapacity: 25,
    durationDays: 30,
  },
  isDesktop: true,
  teamInvitations: [],
  patientInvitations: [],
  onRefresh: jest.fn(),
};

const joinPath = "/join/clinic#token=" + "a".repeat(64);
const expectedUrl = window.location.origin + joinPath;
const qrImage = "data:image/png;base64,dGVzdA==";

const response = (days = 30, path = joinPath) => ({
  ok: true,
  status: 201,
  json: async () => ({
    joinPath: path,
    accessDurationDays: days,
  }),
});

const button = (key: string) =>
  screen.getByRole("button", {
    name: i18n.t(`organizationInvitations.${key}`),
  });

function openPilot() {
  fireEvent.click(button("card.open"));
  fireEvent.click(button("context.pilot"));
}

async function generate() {
  fireEvent.click(button("link.generate"));
  await waitFor(() => {
    expect(button("link.copy")).toBeEnabled();
  });
}

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage("en");

  mockFetch.mockReset();
  mockFetch.mockResolvedValue(response());
  global.fetch = mockFetch as typeof fetch;

  mockCopy.mockReset();
  mockCopy.mockResolvedValue(undefined);

  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: mockCopy },
  });

  mockQr.mockReset();
  mockQr.mockResolvedValue(qrImage);
});

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;

  if (originalClipboard) {
    Object.defineProperty(
      navigator, "clipboard", originalClipboard
    );
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

test.each(["en", "es"])(
  "%s: generation, repeated copying and QR controls remain independent",
  async language => {
    await i18n.changeLanguage(language);
    render(<OrganizationInvitationsAccess {...props} />);
    openPilot();
    await generate();

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockCopy).not.toHaveBeenCalled();
    expect(mockQr).not.toHaveBeenCalled();

    const [url, options] = mockFetch.mock.calls[0];

    expect(url).toBe("/api/clinic-pilot/links/test-pilot-a");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      businessId: props.businessId,
      capacity: 25,
      accessDurationDays: 30,
    });

    fireEvent.click(button("link.copy"));
    fireEvent.click(button("link.copy"));

    expect(mockCopy).toHaveBeenCalledTimes(2);
    expect(mockCopy).toHaveBeenCalledWith(expectedUrl);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    fireEvent.click(button("link.showQr"));

    await waitFor(() => {
      expect(screen.getByAltText(
        i18n.t("organizationInvitations.link.qrAlt")
      )).toHaveAttribute("src", qrImage);
    });

    expect(mockQr).toHaveBeenCalledWith(
      expectedUrl, { width: 420, margin: 2 }
    );

    fireEvent.click(button("link.hideQr"));

    expect(screen.queryByAltText(
      i18n.t("organizationInvitations.link.qrAlt")
    )).toBeNull();

    expect(mockFetch).toHaveBeenCalledTimes(1);
  }
);

test("clipboard failure preserves the existing link", async () => {
  mockCopy.mockRejectedValueOnce(new Error("Clipboard unavailable"));

  render(<OrganizationInvitationsAccess {...props} />);
  openPilot();
  await generate();

  fireEvent.click(button("link.copy"));

  await waitFor(() => {
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: i18n.t("organizationInvitations.link.copyFailed"),
      })
    );
  });

  fireEvent.click(button("link.copy"));

  expect(mockCopy).toHaveBeenCalledTimes(2);
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("QR failure preserves copying without creating another link", async () => {
  mockQr.mockRejectedValueOnce(new Error("QR unavailable"));

  render(<OrganizationInvitationsAccess {...props} />);
  openPilot();
  await generate();

  fireEvent.click(button("link.showQr"));

  await waitFor(() => {
    expect(button("link.copy")).toBeEnabled();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: i18n.t("organizationInvitations.link.qrFailed"),
      })
    );
  });

  fireEvent.click(button("link.copy"));

  expect(mockCopy).toHaveBeenCalledWith(expectedUrl);
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("organization switching hides the previous enrollment link", async () => {
  const { rerender } = render(
    <OrganizationInvitationsAccess {...props} />
  );

  openPilot();
  await generate();

  rerender(
    <OrganizationInvitationsAccess
      {...props}
      businessId="test-organization-b"
    />
  );

  expect(screen.queryByRole("button", {
    name: i18n.t("organizationInvitations.link.copy"),
  })).toBeNull();

  expect(button("link.generate")).toBeEnabled();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("rapid generation clicks cannot create simultaneous requests", async () => {
  let resolveRequest!: (value: ReturnType<typeof response>) => void;

  mockFetch.mockReturnValueOnce(
    new Promise(resolve => { resolveRequest = resolve; })
  );

  render(<OrganizationInvitationsAccess {...props} />);
  openPilot();

  const generateButton = button("link.generate");

  fireEvent.click(generateButton);
  fireEvent.click(generateButton);

  expect(mockFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolveRequest(response());
  });

  expect(button("link.copy")).toBeEnabled();
});

test.each([
  [30, "https://invalid.example/enrollment"],
  [7, joinPath],
])(
  "rejects malformed or mismatched creation responses",
  async (days, path) => {
    mockFetch.mockResolvedValueOnce(response(days, path));

    render(<OrganizationInvitationsAccess {...props} />);
    openPilot();

    fireEvent.click(button("link.generate"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: i18n.t("organizationInvitations.link.failed"),
        })
      );
    });

    expect(screen.queryByRole("button", {
      name: i18n.t("organizationInvitations.link.copy"),
    })).toBeNull();

    expect(mockCopy).not.toHaveBeenCalled();
    expect(mockQr).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  }
);


test("changing access duration hides the mismatched link", async () => {
  render(<OrganizationInvitationsAccess {...props} />);
  openPilot();
  await generate();

  fireEvent.click(screen.getByRole("button", {
    name: i18n.t("organizationInvitations.access.days", {
      count: 7,
    }),
  }));

  expect(screen.queryByRole("button", {
    name: i18n.t("organizationInvitations.link.copy"),
  })).toBeNull();

  expect(button("link.generate")).toBeEnabled();
  expect(mockFetch).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", {
    name: i18n.t("organizationInvitations.access.days", {
      count: 30,
    }),
  }));

  expect(button("link.copy")).toBeEnabled();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("delayed QR generation cannot expose a link in another organization", async () => {
  let resolveQr!: (value: string) => void;

  mockQr.mockReturnValueOnce(
    new Promise<string>(resolve => {
      resolveQr = resolve;
    })
  );

  const { rerender } = render(
    <OrganizationInvitationsAccess {...props} />
  );

  openPilot();
  await generate();

  fireEvent.click(button("link.showQr"));

  expect(mockQr).toHaveBeenCalledTimes(1);

  rerender(
    <OrganizationInvitationsAccess
      {...props}
      businessId="test-organization-b"
      pilot={{ ...props.pilot, id: "test-pilot-b" }}
    />
  );

  await act(async () => {
    resolveQr(qrImage);
  });

  expect(screen.queryByAltText(
    i18n.t("organizationInvitations.link.qrAlt")
  )).toBeNull();

  expect(button("link.generate")).toBeEnabled();

  const secondPath = "/join/clinic#token=" + "b".repeat(64);
  mockFetch.mockResolvedValueOnce(response(30, secondPath));

  await generate();

  expect(screen.queryByAltText(
    i18n.t("organizationInvitations.link.qrAlt")
  )).toBeNull();

  fireEvent.click(button("link.copy"));

  expect(mockCopy).toHaveBeenCalledWith(
    window.location.origin + secondPath
  );

  const secondImage = "data:image/png;base64,dGVzdDI=";
  mockQr.mockResolvedValueOnce(secondImage);

  fireEvent.click(button("link.showQr"));

  await waitFor(() => {
    expect(screen.getByAltText(
      i18n.t("organizationInvitations.link.qrAlt")
    )).toHaveAttribute("src", secondImage);
  });

  expect(mockFetch).toHaveBeenCalledTimes(2);
  expect(mockQr).toHaveBeenLastCalledWith(
    window.location.origin + secondPath,
    { width: 420, margin: 2 }
  );
});
