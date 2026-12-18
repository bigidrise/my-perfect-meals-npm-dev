/** @jest-environment jsdom */

import React from "react";
import { render, screen, act, fireEvent } from "@testing-library/react";
import {
  BuilderCalendarBoundary,
  useBuilderTimezone,
  resolveNutritionTimezone,
} from "@/components/BuilderCalendarBoundary";
import { apiRequest } from "@/lib/queryClient";

const mockAuth = {
  user: { id: "test-viewer", timezone: "America/Chicago" },
  loading: false,
};

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuth,
}));

jest.mock("@/lib/queryClient", () => ({
  apiRequest: jest.fn(),
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const request = apiRequest as jest.Mock;

function CalendarProbe() {
  return <div data-testid="calendar">{useBuilderTimezone()}</div>;
}

function view(clientId?: string) {
  return (
    <BuilderCalendarBoundary clientId={clientId}>
      <CalendarProbe />
    </BuilderCalendarBoundary>
  );
}

beforeEach(() => {
  request.mockReset();
  mockAuth.user = {
    id: "test-viewer",
    timezone: "America/Chicago",
  };
  mockAuth.loading = false;
});

describe("International builder calendar boundary", () => {
  test("personal builder uses saved account timezone", () => {
    mockAuth.user.timezone = "Asia/Kolkata";
    render(view());
    expect(screen.getByTestId("calendar").textContent)
      .toBe("Asia/Kolkata");
    expect(request).not.toHaveBeenCalled();
  });

  test("missing or invalid timezone resolves to UTC", () => {
    expect(resolveNutritionTimezone(null)).toBe("UTC");
    expect(resolveNutritionTimezone("invalid-zone")).toBe("UTC");
  });

  test("authentication loading prevents builder initialization", () => {
    mockAuth.loading = true;
    render(view("test-client"));
    expect(screen.queryByTestId("calendar")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  test("delegated builder waits for authorized client timezone", async () => {
    request.mockResolvedValue({ timezone: "Asia/Kolkata" });
    render(view("test-client"));

    expect(screen.queryByTestId("calendar")).toBeNull();

    expect((await screen.findByTestId("calendar")).textContent)
      .toBe("Asia/Kolkata");

    expect(request).toHaveBeenCalledWith(
      "/api/pro/clients/test-client/calendar-context"
    );
  });

  test("denied lookup blocks builder and supports retry", async () => {
    request.mockRejectedValueOnce(new Error("403"));
    render(view("test-client"));

    await screen.findByRole("alert");
    expect(screen.queryByTestId("calendar")).toBeNull();

    request.mockResolvedValueOnce({ timezone: "Pacific/Auckland" });
    fireEvent.click(screen.getByRole("button"));

    expect((await screen.findByTestId("calendar")).textContent)
      .toBe("Pacific/Auckland");
  });

  test("switching clients requires a fresh authorized lookup", async () => {
    request.mockResolvedValueOnce({ timezone: "Asia/Kolkata" });

    const { rerender } = render(view("client-a"));
    await screen.findByTestId("calendar");

    let resolveB!: (value: unknown) => void;

    request.mockImplementationOnce(() =>
      new Promise(resolve => { resolveB = resolve; })
    );

    rerender(view("client-b"));
    expect(screen.queryByTestId("calendar")).toBeNull();

    request.mockResolvedValueOnce({ timezone: "Europe/London" });
    rerender(view("client-a"));

    expect(screen.queryByTestId("calendar")).toBeNull();

    expect((await screen.findByTestId("calendar")).textContent)
      .toBe("Europe/London");

    await act(async () => {
      resolveB({ timezone: "Pacific/Auckland" });
    });

    expect(screen.getByTestId("calendar").textContent)
      .toBe("Europe/London");

    expect(request).toHaveBeenCalledTimes(3);
  });

  test("malformed calendar response blocks initialization", async () => {
    request.mockResolvedValue({});
    render(view("test-client"));

    await screen.findByRole("alert");
    expect(screen.queryByTestId("calendar")).toBeNull();
  });
});
