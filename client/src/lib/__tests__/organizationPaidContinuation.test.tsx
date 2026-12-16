/** @jest-environment jsdom */
import React from "react";
import {
  act, cleanup, fireEvent, render, screen, waitFor
} from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import OrganizationPaidContinuation from "@/components/business/OrganizationPaidContinuation";

const mockFetch = jest.fn();

const mockNavigateCheckout = jest.fn();

jest.mock("@/lib/organizationCheckoutNavigation", () => ({
  navigateOrganizationCheckout: (url: string) =>
    mockNavigateCheckout(url),
}));

let mockUser: { id: string } | null;
let mockLoading = false;

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    loading: mockLoading,
  }),
}));

jest.mock("@/lib/auth", () => ({
  getAuthHeaders: () => ({}),
}));

const originalFetch = global.fetch;

const validQuote = {
  priceId: "price_SyntheticTest",
  unitAmount: 4499,
  currency: "usd",
  interval: "month",
  intervalCount: 1,
  termsVersion: "organization-monthly-v1",
};

const response = (data: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 409,
  json: async () => data,
});

const tr = (key: string) =>
  i18n.t(`organizationPaidContinuation.${key}`);

const button = (key: string) =>
  screen.getByRole("button", { name: tr(key) });

function open(businessId = "synthetic-org-a") {
  return render(
    <OrganizationPaidContinuation businessId={businessId} />
  );
}

async function review() {
  fireEvent.click(button("reviewPrice"));

  await waitFor(() => {
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });
}

function accept() {
  fireEvent.click(screen.getByRole("checkbox"));
}

function deferred() {
  let resolve!: (value: any) => void;

  const promise = new Promise<any>(r => {
    resolve = r;
  });

  return { promise, resolve };
}

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage("en");

  mockUser = { id: "synthetic-user-a" };
  mockLoading = false;

  mockFetch.mockReset();
  mockFetch.mockResolvedValue(response(validQuote));

  global.fetch = mockFetch as typeof fetch;
});

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

test.each(["en", "es"])(
  "%s: displays subscription benefits and billing disclosures",
  async language => {
    await i18n.changeLanguage(language);
    open();

    expect(screen.getByText(tr("title"))).toBeInTheDocument();
    expect(screen.getByText(tr("description"))).toBeInTheDocument();

    await review();

    for (const key of [
      "ownerAccess",
      "studioAccess",
      "organizationManagement",
      "partnerAccess",
      "foundingPartner",
      "noDuplicateSubscription",
      "teamAccess",
      "billingTitle",
      "billingDescription",
      "renewal",
      "noAutomaticConversion",
      "consent",
      "declineContinuation",
    ]) {
      expect(screen.getByText(tr(key))).toBeInTheDocument();
    }

    const price = new Intl.NumberFormat(
      language === "es" ? "es-US" : "en-US",
      { style: "currency", currency: "USD" }
    ).format(44.99);

    expect(screen.getByText(
      i18n.t("organizationPaidContinuation.monthlyPrice", { price })
    )).toBeInTheDocument();

    expect(button("continueCheckout")).toBeDisabled();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  }
);

test("language switching preserves reviewed quote and consent", async () => {
  open();
  await review();
  accept();

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(screen.getByRole("checkbox")).toBeChecked();
  expect(button("continueCheckout")).toBeEnabled();
  expect(screen.getByText(tr("renewal"))).toBeInTheDocument();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test.each([
  ["incorrect amount", { unitAmount: 4999 }],
  ["zero amount", { unitAmount: 0 }],
  ["fractional amount", { unitAmount: 4499.5 }],
  ["incorrect currency", { currency: "eur" }],
  ["incorrect interval", { interval: "year" }],
  ["incorrect interval count", { intervalCount: 2 }],
  ["incorrect terms version", { termsVersion: "obsolete" }],
  ["invalid price identity", { priceId: "invalid" }],
  ["missing price identity", { priceId: undefined }],
])("rejects quote with %s", async (_label, patch) => {
  mockFetch.mockResolvedValueOnce(
    response({ ...validQuote, ...patch })
  );

  open();
  fireEvent.click(button("reviewPrice"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    tr("quoteUnavailable")
  );

  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test.each([null, [], "invalid", 123, {}])(
  "rejects malformed quote: %p",
  async payload => {
    mockFetch.mockResolvedValueOnce(response(payload));

    open();
    fireEvent.click(button("reviewPrice"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      tr("quoteUnavailable")
    );

    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  }
);

test("checkout requires explicit consent and preserves exact payload", async () => {
  open();
  await review();

  fireEvent.click(button("continueCheckout"));
  expect(mockFetch).toHaveBeenCalledTimes(1);

  accept();

  mockFetch.mockResolvedValueOnce(response({
    code: "BILLING_VERIFICATION_PENDING",
  }, false));

  fireEvent.click(button("continueCheckout"));

  await screen.findByRole("alert");

  expect(mockFetch).toHaveBeenCalledTimes(2);

  const [url, options] = mockFetch.mock.calls[1];

  expect(url).toBe("/api/stripe/checkout/business");
  expect(options.method).toBe("POST");

  expect(JSON.parse(options.body)).toEqual({
    businessId: "synthetic-org-a",
    seats: 1,
    billingConsent: {
      accepted: true,
      priceId: validQuote.priceId,
      termsVersion: validQuote.termsVersion,
    },
  });

  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(button("continueCheckout")).toBeDisabled();
});

test("organization switching discards quote and consent", async () => {
  const view = open();

  await review();
  accept();

  view.rerender(
    <OrganizationPaidContinuation businessId="synthetic-org-b" />
  );

  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(button("reviewPrice")).toBeEnabled();

  await review();

  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(mockFetch.mock.calls[1][0]).toContain(
    "businessId=synthetic-org-b"
  );
});

test("account switching discards quote and consent", async () => {
  const view = open();

  await review();
  accept();

  mockUser = { id: "synthetic-user-b" };

  view.rerender(
    <OrganizationPaidContinuation businessId="synthetic-org-a" />
  );

  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(button("reviewPrice")).toBeEnabled();
});

test("unauthenticated customers cannot initiate review", () => {
  mockUser = null;
  open();

  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(mockFetch).not.toHaveBeenCalled();
});

test("authentication loading prevents review", () => {
  mockLoading = true;
  open();

  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(mockFetch).not.toHaveBeenCalled();
});

test("duplicate quote requests are prevented", async () => {
  const pending = deferred();
  mockFetch.mockReturnValueOnce(pending.promise);

  open();

  const reviewButton = button("reviewPrice");

  fireEvent.click(reviewButton);
  fireEvent.click(reviewButton);

  expect(mockFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    pending.resolve(response(validQuote));
  });

  expect(screen.getByRole("checkbox")).toBeInTheDocument();
});

test("duplicate checkout requests are prevented", async () => {
  open();
  await review();
  accept();

  const pending = deferred();
  mockFetch.mockReturnValueOnce(pending.promise);

  const checkoutButton = button("continueCheckout");

  fireEvent.click(checkoutButton);
  fireEvent.click(checkoutButton);

  expect(mockFetch).toHaveBeenCalledTimes(2);

  await act(async () => {
    pending.resolve(response({}, false));
  });

  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

test("organization switching cancels and ignores an outdated quote", async () => {
  const pending = deferred();
  mockFetch.mockReturnValueOnce(pending.promise);

  const view = open();
  fireEvent.click(button("reviewPrice"));

  const signal = mockFetch.mock.calls[0][1].signal;

  view.rerender(
    <OrganizationPaidContinuation businessId="synthetic-org-b" />
  );

  expect(signal.aborted).toBe(true);

  await act(async () => {
    pending.resolve(response(validQuote));
  });

  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(button("reviewPrice")).toBeEnabled();
});

test("unmount cancels an outstanding checkout request", async () => {
  const view = open();
  await review();
  accept();

  const pending = deferred();
  mockFetch.mockReturnValueOnce(pending.promise);

  fireEvent.click(button("continueCheckout"));

  const signal = mockFetch.mock.calls[1][1].signal;

  view.unmount();

  expect(signal.aborted).toBe(true);

  await act(async () => {
    pending.resolve(response({
      url: "https://checkout.stripe.com/c/pay/cs_test_Synthetic",
    }));
  });
});

test("structured billing errors react to language changes", async () => {
  mockFetch.mockResolvedValueOnce(response({
    code: "COMPLIMENTARY_PILOT_ACTIVE",
    error: "Synthetic private diagnostic",
  }, false));

  open();
  fireEvent.click(button("reviewPrice"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.codes.COMPLIMENTARY_PILOT_ACTIVE")
  );

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(screen.getByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.codes.COMPLIMENTARY_PILOT_ACTIVE")
  );

  expect(screen.getByRole("alert")).not.toHaveTextContent(
    "Synthetic private diagnostic"
  );

  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("unknown billing diagnostics use the safe fallback", async () => {
  mockFetch.mockResolvedValueOnce(response({
    code: "UNKNOWN_INTERNAL_ERROR",
    error: "Synthetic private diagnostic",
  }, false));

  open();
  fireEvent.click(button("reviewPrice"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.fallbacks.billing")
  );

  expect(screen.getByRole("alert")).not.toHaveTextContent(
    "Synthetic private diagnostic"
  );
});

test("quote network failure is localized", async () => {
  mockFetch.mockRejectedValueOnce(
    new Error("Synthetic network diagnostic")
  );

  open();
  fireEvent.click(button("reviewPrice"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    tr("quoteUnavailable")
  );
});

test("uncertain checkout result preserves billing warning", async () => {
  open();
  await review();
  accept();

  mockFetch.mockRejectedValueOnce(
    new Error("Synthetic network diagnostic")
  );

  fireEvent.click(button("continueCheckout"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.fallbacks.billing")
  );

  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

test.each([
  "http://checkout.stripe.com/c/pay/test",
  "https://checkout.stripe.com.example.com/c/pay/test",
  "https://example.com/checkout.stripe.com/",
  "https://checkout.stripe.com:8443/c/pay/test",
  "https://user@checkout.stripe.com/c/pay/test",
  "https://checkout.stripe.com/",
  "javascript:alert(1)",
  "//checkout.stripe.com/c/pay/test",
  null,
  123,
])("rejects untrusted checkout destination: %p", async url => {
  open();
  await review();
  accept();

  mockFetch.mockResolvedValueOnce(response({ url }));

  fireEvent.click(button("continueCheckout"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    tr("invalidCheckout")
  );

  expect(mockNavigateCheckout).not.toHaveBeenCalled();

  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

test.each([
  "https://example.com/business-dashboard",
  "//example.com/business-dashboard",
  "/checkout/success?session_id=cs_test_Synthetic",
  "/business-dashboard?checkout=success&session_id=invalid",
  "/business-dashboard?checkout=success&session_id=cs_test_Synthetic&extra=1",
  "/business-dashboard?checkout=success&session_id=cs_test_Synthetic#extra",
  null,
])("rejects invalid recovery destination: %p", async recoveryUrl => {
  open();
  await review();
  accept();

  mockFetch.mockResolvedValueOnce(response({
    code: "BILLING_VERIFICATION_PENDING",
    recoveryUrl,
  }, false));

  fireEvent.click(button("continueCheckout"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    tr("invalidRecovery")
  );

  expect(mockNavigateCheckout).not.toHaveBeenCalled();

  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

test("recovery requires the expected server error code", async () => {
  open();
  await review();
  accept();

  mockFetch.mockResolvedValueOnce(response({
    code: "UNKNOWN_ERROR",
    recoveryUrl:
      "/business-dashboard?checkout=success&session_id=cs_test_Synthetic",
  }, false));

  fireEvent.click(button("continueCheckout"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    tr("invalidRecovery")
  );

  expect(mockNavigateCheckout).not.toHaveBeenCalled();
});


test.each(["test", "live"])(
  "verified Stripe %s destination navigates exactly once",
  async mode => {
    open();
    await review();
    accept();

    const url =
      `https://checkout.stripe.com/c/pay/cs_${mode}_Synthetic`;

    mockFetch.mockResolvedValueOnce(response({ url }));

    fireEvent.click(button("continueCheckout"));

    await waitFor(() => {
      expect(mockNavigateCheckout).toHaveBeenCalledTimes(1);
      expect(mockNavigateCheckout).toHaveBeenCalledWith(url);
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  }
);

test.each(["test", "live"])(
  "verified %s billing recovery navigates without another payment request",
  async mode => {
    open();
    await review();
    accept();

    const recoveryUrl =
      `/business-dashboard?checkout=success&session_id=cs_${mode}_Synthetic`;

    mockFetch.mockResolvedValueOnce(response({
      code: "BILLING_VERIFICATION_PENDING",
      recoveryUrl,
    }, false));

    fireEvent.click(button("continueCheckout"));

    await waitFor(() => {
      expect(mockNavigateCheckout).toHaveBeenCalledTimes(1);
      expect(mockNavigateCheckout).toHaveBeenCalledWith(recoveryUrl);
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
  }
);

test.each([400, 401, 403, 404, 422, 500, 503])(
  "billing recovery rejects unexpected HTTP status %i",
  async status => {
    open();
    await review();
    accept();

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status,
      json: async () => ({
        code: "BILLING_VERIFICATION_PENDING",
        recoveryUrl:
          "/business-dashboard?checkout=success&session_id=cs_test_Synthetic",
      }),
    });

    fireEvent.click(button("continueCheckout"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      tr("invalidRecovery")
    );

    expect(mockNavigateCheckout).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  }
);

test("account switching prevents navigation from an outdated checkout", async () => {
  const view = open();

  await review();
  accept();

  const pending = deferred();

  mockFetch.mockReturnValueOnce(pending.promise);

  fireEvent.click(button("continueCheckout"));

  const signal = mockFetch.mock.calls[1][1].signal;

  mockUser = { id: "synthetic-user-b" };

  view.rerender(
    <OrganizationPaidContinuation businessId="synthetic-org-a" />
  );

  expect(signal.aborted).toBe(true);

  await act(async () => {
    pending.resolve(response({
      url: "https://checkout.stripe.com/c/pay/cs_test_Synthetic",
    }));
  });

  expect(mockNavigateCheckout).not.toHaveBeenCalled();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});

test("organization switching prevents outdated payment recovery navigation", async () => {
  const view = open();

  await review();
  accept();

  const pending = deferred();

  mockFetch.mockReturnValueOnce(pending.promise);

  fireEvent.click(button("continueCheckout"));

  const signal = mockFetch.mock.calls[1][1].signal;

  view.rerender(
    <OrganizationPaidContinuation businessId="synthetic-org-b" />
  );

  expect(signal.aborted).toBe(true);

  await act(async () => {
    pending.resolve(response({
      code: "BILLING_VERIFICATION_PENDING",
      recoveryUrl:
        "/business-dashboard?checkout=success&session_id=cs_test_Synthetic",
    }, false));
  });

  expect(mockNavigateCheckout).not.toHaveBeenCalled();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});


test.each([
  ...Array.from({ length: 32 }, (_, index) => index),
  127,
])("rejects checkout URL containing ASCII control %i", async code => {
  open();
  await review();
  accept();

  const url =
    "https://checkout.stripe.com/c/pay/cs_test_" +
    String.fromCharCode(code) +
    "Synthetic";

  mockFetch.mockResolvedValueOnce(response({ url }));

  fireEvent.click(button("continueCheckout"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    tr("invalidCheckout")
  );

  expect(mockNavigateCheckout).not.toHaveBeenCalled();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(button("continueCheckout")).toBeDisabled();
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

describe.each(["en", "es"])(
  "%s: ambiguous server checkout failures",
  language => {
    test.each([500, 502, 503, 504])(
      "HTTP %i preserves the billing verification warning",
      async status => {
        await i18n.changeLanguage(language);

        open();
        await review();
        accept();

        mockFetch.mockResolvedValueOnce({
          ok: false,
          status,
          json: async () => ({
            code: "SERVER_ERROR",
            error: "Synthetic private server diagnostic",
          }),
        });

        fireEvent.click(button("continueCheckout"));

        const alert = await screen.findByRole("alert");

        expect(alert).toHaveTextContent(
          i18n.t("businessApiErrors.fallbacks.billing")
        );

        expect(alert).not.toHaveTextContent(
          "Synthetic private server diagnostic"
        );

        expect(mockNavigateCheckout).not.toHaveBeenCalled();
        expect(screen.getByRole("checkbox")).not.toBeChecked();
        expect(button("continueCheckout")).toBeDisabled();
        expect(mockFetch).toHaveBeenCalledTimes(2);
      }
    );
  }
);

test("ordinary checkout rejection retains its structured localized error", async () => {
  open();
  await review();
  accept();

  mockFetch.mockResolvedValueOnce(response({
    code: "COMPLIMENTARY_PILOT_ACTIVE",
    error: "Synthetic private diagnostic",
  }, false));

  fireEvent.click(button("continueCheckout"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.codes.COMPLIMENTARY_PILOT_ACTIVE")
  );

  expect(mockNavigateCheckout).not.toHaveBeenCalled();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

test("unmounted checkout cannot navigate after a delayed response", async () => {
  const view = open();

  await review();
  accept();

  const pending = deferred();

  mockFetch.mockReturnValueOnce(pending.promise);

  fireEvent.click(button("continueCheckout"));

  view.unmount();

  await act(async () => {
    pending.resolve(response({
      url: "https://checkout.stripe.com/c/pay/cs_test_Synthetic",
    }));
  });

  expect(mockNavigateCheckout).not.toHaveBeenCalled();
});
