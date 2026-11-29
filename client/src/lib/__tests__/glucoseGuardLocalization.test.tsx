/** @jest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { GlucoseGuardToggle } from "@/components/GlucoseGuardToggle";

const mockNavigate = jest.fn();
const mockGlucoseLogs = jest.fn();

jest.mock("wouter", () => ({
  useLocation: () => ["/fridge-rescue", mockNavigate],
}));

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "test-user" } }),
}));

jest.mock("@/hooks/useDiabetes", () => ({
  useGlucoseLogs: (...args: unknown[]) => mockGlucoseLogs(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockGlucoseLogs.mockReturnValue({ data: { data: [] } });
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("en");
});

function setReading(valueMgdl: number, ageMinutes = 15) {
  mockGlucoseLogs.mockReturnValue({
    data: {
      data: [{
        valueMgdl,
        recordedAt: new Date(
          Date.now() - ageMinutes * 60000
        ).toISOString(),
      }],
    },
  });
}

describe.each(["en", "es"])(
  "GlucoseGuard localization in %s",
  (language) => {
    const es = language === "es";

    beforeEach(async () => {
      await i18n.changeLanguage(language);
    });

    it("renders localized heading and missing reading", () => {
      render(<GlucoseGuardToggle />);
      expect(screen.getByText(/GlucoseGuard™/)).toBeInTheDocument();
      expect(screen.getByText(
        es ? "Registrar lectura" : "Log Reading"
      )).toBeInTheDocument();
      expect(screen.getByRole("button", {
        name: es ? "Registrar lectura de glucosa" : "Log glucose reading",
      })).toHaveTextContent(es ? "Registrar" : "Log");
    });

    it.each([
      [69, "low", "Low", "Baja"],
      [70, "low-normal", "Low-Normal", "Normal baja"],
      [80, "low-normal", "Low-Normal", "Normal baja"],
      [81, "in-range", "In Range", "En rango"],
      [140, "in-range", "In Range", "En rango"],
      [141, "elevated", "Elevated", "Elevada"],
      [180, "elevated", "Elevated", "Elevada"],
      [181, "high-risk", "High", "Alta"],
    ])("preserves classification at %i mg/dL", (value, state, en, spanish) => {
      setReading(Number(value));
      const onChange = jest.fn();

      render(<GlucoseGuardToggle onStateChange={onChange} />);

      const label = es ? spanish : en;

      expect(screen.getByRole("button", {
        name: `${es ? "GlucoseGuard activo" : "GlucoseGuard active"}: ${label}`,
      })).toHaveTextContent(String(label));

      expect(screen.getByText(`${value} mg/dL`)).toBeInTheDocument();
      expect(onChange).toHaveBeenCalledWith(state, value);
    });

    it("localizes minute timestamps", () => {
      setReading(100, 15);
      render(<GlucoseGuardToggle />);
      expect(screen.getByText(
        es ? "Registrada hace 15 min" : "Logged 15m ago"
      )).toBeInTheDocument();
    });

    it("localizes hour timestamps", () => {
      setReading(100, 135);
      render(<GlucoseGuardToggle />);
      expect(screen.getByText(
        es ? "Registrada hace 2 h 15 min" : "Logged 2h 15m ago"
      )).toBeInTheDocument();
    });

    it("preserves the four-hour freshness boundary", () => {
      setReading(100, 240);
      const onChange = jest.fn();
      render(<GlucoseGuardToggle onStateChange={onChange} />);
      expect(onChange).toHaveBeenCalledWith("in-range", 100);
    });

    it("preserves stale reading behavior", () => {
      setReading(100, 241);
      const onChange = jest.fn();
      render(<GlucoseGuardToggle onStateChange={onChange} />);
      expect(onChange).toHaveBeenCalledWith("stale", 100);
      expect(screen.getByRole("button")).toHaveTextContent(
        es ? "Registrar" : "Log"
      );
      expect(screen.queryByText(/Logged|Registrada hace/)).not.toBeInTheDocument();
    });

    it("navigates to the Diabetic Hub", () => {
      render(<GlucoseGuardToggle />);
      fireEvent.click(screen.getByRole("button"));
      expect(mockNavigate).toHaveBeenCalledWith("/diabetic-hub");
    });

    it("prevents navigation when disabled", () => {
      render(<GlucoseGuardToggle disabled />);
      const button = screen.getByRole("button");
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  }
);
