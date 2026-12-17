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
import MemberClientAccountingModal from "@/components/business/MemberClientAccountingModal";

jest.mock("@/lib/auth", () => ({
  getAuthHeaders: () => ({}),
}));

jest.mock("@/lib/resolveApiBase", () => ({
  apiUrl: (path: string) => path,
}));

const mockFetch = jest.fn();
const originalFetch = global.fetch;
const onClose = jest.fn();

const memberId = "synthetic-member-a";

function memberData(
  id = memberId,
  overrides: Record<string, unknown> = {}
) {
  return {
    member: {
      id,
      name: `Synthetic ${id}`,
      email: `${id}@example.com`,
      role: "coach",
      seatStatus: "active",
    },
    policy: "allowed_with_disclosure",
    organizationClients: {
      count: 0,
      clients: [],
    },
    personalClients: {
      count: 0,
      identitiesVisible: false,
    },
    unknownClientCount: 2,
    compliance: "unknown",
    ...overrides,
  };
}

function response(payload: unknown, ok = true) {
  return {
    ok,
    json: async () => payload,
  };
}

function show(id = memberId) {
  return render(
    <MemberClientAccountingModal
      memberId={id}
      onClose={onClose}
    />
  );
}

async function expectMember(id = memberId) {
  await screen.findByText(`Synthetic ${id}`);
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockFetch.mockReset();
  global.fetch = mockFetch;
  await i18n.changeLanguage("en");
  mockFetch.mockResolvedValue(response(memberData()));
});

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

test.each(["en", "es"])(
  "renders localized accounting and privacy disclosures in %s",
  async (language) => {
    await i18n.changeLanguage(language);
    show();
    await expectMember();

    for (const key of [
      "memberClientAccounting.title",
      "memberClientAccounting.policyTitle",
      "memberClientAccounting.classificationNotice",
      "memberClientAccounting.countNotice",
      "memberClientAccounting.compliance.unknown",
      "memberClientAccounting.organizationClients.empty",
      "memberClientAccounting.personalClients.countUnavailable",
      "memberClientAccounting.personalClients.disclosure",
      "businessDashboard.roles.coach",
      "businessDashboard.statuses.active",
      "businessDashboard.policies.withDisclosure",
    ]) {
      expect(screen.getByText(i18n.t(key))).toBeInTheDocument();
    }

    expect(screen.getByText(
      i18n.t("memberClientAccounting.unclassified", { count: 2 })
    )).toBeInTheDocument();

    expect(mockFetch).toHaveBeenCalledTimes(1);
  }
);

test("language switching translates existing data without refetching", async () => {
  show();
  await expectMember();

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(screen.getByText(
    i18n.t("memberClientAccounting.title")
  )).toBeInTheDocument();

  expect(screen.getByText(
    i18n.t("memberClientAccounting.classificationNotice")
  )).toBeInTheDocument();

  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("singular connection counts are localized", async () => {
  mockFetch.mockResolvedValue(response(
    memberData(memberId, { unknownClientCount: 1 })
  ));

  show();
  await expectMember();

  expect(screen.getByText(
    i18n.t("memberClientAccounting.unclassified", { count: 1 })
  )).toBeInTheDocument();
});

test("zero connections do not imply a complete compliance audit", async () => {
  mockFetch.mockResolvedValue(response(
    memberData(memberId, {
      unknownClientCount: 0,
      compliance: "compliant",
    })
  ));

  show();
  await expectMember();

  expect(screen.getByText(
    i18n.t("memberClientAccounting.compliance.compliantDescription")
  )).toBeInTheDocument();

  expect(screen.getByText(
    i18n.t("memberClientAccounting.personalClients.countUnavailable")
  )).toBeInTheDocument();

  expect(screen.queryByText("0 personal clients")).toBeNull();
});

test.each([
  ["org_only", "restricted"],
  ["allowed", "allowed"],
])("preserves recognized policy display: %s", async (policy, key) => {
  mockFetch.mockResolvedValue(response(
    memberData(memberId, { policy })
  ));

  show();
  await expectMember();

  expect(screen.getByText(
    i18n.t(`memberClientAccounting.personalClients.${key}`)
  )).toBeInTheDocument();
});

test("unknown policy does not imply personal-client permission", async () => {
  mockFetch.mockResolvedValue(response(
    memberData(memberId, { policy: "unexpected_policy" })
  ));

  show();
  await expectMember();

  expect(screen.getByText(
    i18n.t("memberClientAccounting.unknownPolicy")
  )).toBeInTheDocument();

  for (const key of ["allowed", "disclosure", "restricted"]) {
    expect(screen.queryByText(
      i18n.t(`memberClientAccounting.personalClients.${key}`)
    )).toBeNull();
  }

  expect(screen.queryByText("unexpected_policy")).toBeNull();
});

test("recognized API errors translate without another request", async () => {
  mockFetch.mockResolvedValue(response({
    error: "Member not found in this organization.",
  }, false));

  show();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.codes.MEMBER_NOT_FOUND")
  );

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(screen.getByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.codes.MEMBER_NOT_FOUND")
  );

  expect(mockFetch).toHaveBeenCalledTimes(1);
});

test("unknown API diagnostics are not exposed", async () => {
  const diagnostic = "Synthetic internal database diagnostic";

  mockFetch.mockResolvedValue(response({
    error: diagnostic,
  }, false));

  show();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.fallbacks.memberAccounting")
  );

  expect(screen.queryByText(diagnostic)).toBeNull();
});

test("incorrect returned member identity is rejected", async () => {
  mockFetch.mockResolvedValue(response(
    memberData("synthetic-unexpected-member")
  ));

  show();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    i18n.t("businessApiErrors.fallbacks.memberAccounting")
  );

  expect(screen.queryByText(
    "Synthetic synthetic-unexpected-member"
  )).toBeNull();
});

test("previous member information is hidden during member switching", async () => {
  show();
  await expectMember();

  cleanup();

  let resolveNext!: (value: unknown) => void;

  mockFetch.mockResolvedValueOnce(response(memberData()));
  mockFetch.mockReturnValueOnce(new Promise(resolve => {
    resolveNext = resolve;
  }));

  const { rerender } = show();
  await expectMember();

  const nextId = "synthetic-member-b";

  rerender(
    <MemberClientAccountingModal
      memberId={nextId}
      onClose={onClose}
    />
  );

  expect(screen.queryByText(`Synthetic ${memberId}`)).toBeNull();
  expect(screen.getByRole("status")).toBeInTheDocument();

  await act(async () => {
    resolveNext(response(memberData(nextId)));
  });

  await expectMember(nextId);
});

test.each(["success", "error"])(
  "outdated member %s response cannot overwrite the selected member",
  async (outcome) => {
    let resolveOld!: (value: unknown) => void;

    mockFetch.mockReturnValueOnce(new Promise(resolve => {
      resolveOld = resolve;
    }));

    const nextId = "synthetic-member-b";

    mockFetch.mockResolvedValueOnce(response(memberData(nextId)));

    const { rerender } = show();

    const oldSignal = mockFetch.mock.calls[0][1].signal;

    rerender(
      <MemberClientAccountingModal
        memberId={nextId}
        onClose={onClose}
      />
    );

    await expectMember(nextId);
    expect(oldSignal.aborted).toBe(true);

    await act(async () => {
      resolveOld(outcome === "success"
        ? response(memberData())
        : response({ error: "Server error." }, false));
    });

    expect(screen.getByText(`Synthetic ${nextId}`)).toBeInTheDocument();
    expect(screen.queryByText(`Synthetic ${memberId}`)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  }
);

test("closing and unmounting cancel outstanding requests", async () => {
  let resolveRequest!: (value: unknown) => void;

  mockFetch.mockReturnValueOnce(new Promise(resolve => {
    resolveRequest = resolve;
  }));

  const { unmount } = show();

  expect(screen.getByRole("status")).toHaveAttribute(
    "aria-label",
    i18n.t("common.loading")
  );

  const signal = mockFetch.mock.calls[0][1].signal;

  fireEvent.click(screen.getByRole("button", {
    name: i18n.t("common.close"),
  }));

  expect(onClose).toHaveBeenCalledTimes(1);

  unmount();
  expect(signal.aborted).toBe(true);

  await act(async () => {
    resolveRequest(response(memberData()));
  });
});
