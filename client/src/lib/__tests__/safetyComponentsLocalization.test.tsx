/** @jest-environment jsdom */

import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { SafetyGuardToggle } from "@/components/SafetyGuardToggle";
import { SafetyPinModal } from "@/components/SafetyPinModal";
import { AllergyConflictModal } from "@/components/AllergyConflictModal";
import { MealSafetyHeading } from "@/components/MealSafetyHeading";
import { apiRequest } from "@/lib/queryClient";

jest.mock("@/lib/queryClient", () => ({
  apiRequest: jest.fn(),
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: jest.fn() }),
}));

jest.mock("@/lib/auth", () => ({
  getAuthHeaders: () => ({}),
}));

jest.mock("@/lib/resolveApiBase", () => ({
  apiUrl: (path: string) => path,
}));

const requestMock = apiRequest as jest.Mock;
const originalFetch = global.fetch;
const fetchMock = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  requestMock.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock as typeof fetch;
});

afterEach(async () => {
  cleanup();
  global.fetch = originalFetch;
  await i18n.changeLanguage("en");
});

describe.each(["en", "es"])(
  "Safety components in %s",
  (language) => {
    beforeEach(async () => {
      await i18n.changeLanguage(language);
    });

    const tr = (key: string, options = {}) =>
      i18n.t(key, options);

    function openToggle(onSafetyChange = jest.fn()) {
      render(
        <SafetyGuardToggle
          safetyEnabled={true}
          onSafetyChange={onSafetyChange}
          allergenContext={["shellfish"]}
        />
      );

      fireEvent.click(
        screen.getByRole("button", {
          name: tr("safetyGuard.activeAria"),
        })
      );

      return onSafetyChange;
    }

    function enterKeypadPin() {
      for (const digit of ["1", "2", "3", "4"]) {
        fireEvent.click(
          screen.getByRole("button", { name: digit })
        );
      }
    }

    function openPinModal() {
      const onClose = jest.fn();
      const onSuccess = jest.fn();

      render(
        <SafetyPinModal
          open={true}
          onClose={onClose}
          onSuccess={onSuccess}
          allergen="shellfish"
          blockedTerm="shellfish"
          mealRequest="Test meal"
        />
      );

      return { onClose, onSuccess };
    }

    function enterModalPin() {
      fireEvent.change(
        screen.getByPlaceholderText("● ● ● ●"),
        { target: { value: "1234" } }
      );
    }

    it("renders the localized Meal Safety heading", () => {
      render(<MealSafetyHeading />);

      expect(screen.getByText(
        language === "es"
          ? "Seguridad de la comida"
          : "Meal Safety"
      )).toBeInTheDocument();
    });

    it("requires four PIN digits before enabling override", () => {
      const onChange = openToggle();

      const confirm = screen.getByRole("button", {
        name: tr("safetyGuard.confirmOverride"),
      });

      expect(confirm).toBeDisabled();

      enterKeypadPin();

      expect(confirm).toBeEnabled();
      expect(onChange).not.toHaveBeenCalled();
      expect(requestMock).not.toHaveBeenCalled();
    });

    it("keeps protection enabled after an incorrect PIN", async () => {
      requestMock.mockRejectedValueOnce(
        new Error("Incorrect PIN")
      );

      const onChange = openToggle();
      enterKeypadPin();

      fireEvent.click(screen.getByRole("button", {
        name: tr("safetyGuard.confirmOverride"),
      }));

      expect(await screen.findByText(
        tr("safetyGuard.incorrectPin")
      )).toBeInTheDocument();

      expect(onChange).not.toHaveBeenCalled();
    });

    it("preserves remaining PIN attempt counts", async () => {
      requestMock.mockRejectedValueOnce(
        new Error("Incorrect PIN: 2 attempts remaining")
      );

      const onChange = openToggle();
      enterKeypadPin();

      fireEvent.click(screen.getByRole("button", {
        name: tr("safetyGuard.confirmOverride"),
      }));

      expect(await screen.findByText(
        tr("safetyGuard.attemptsRemaining", { count: 2 })
      )).toBeInTheDocument();

      expect(onChange).not.toHaveBeenCalled();
    });

    it("passes the canonical allergen and authorized token", async () => {
      requestMock.mockResolvedValueOnce({
        overrideToken: "test-override-token",
      });

      const onChange = openToggle();
      enterKeypadPin();

      fireEvent.click(screen.getByRole("button", {
        name: tr("safetyGuard.confirmOverride"),
      }));

      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith(
          false, "test-override-token"
        );
      });

      const [path, options] = requestMock.mock.calls[0];

      expect(path).toBe("/api/safety-pin/verify-override");
      expect(JSON.parse(options.body)).toMatchObject({
        pin: "1234",
        allergen: "shellfish",
      });
    });

    it("renders the localized PIN modal and safety warning", () => {
      openPinModal();

      expect(screen.getByText(
        tr("safetyGuard.overrideModalTitle")
      )).toBeInTheDocument();

      expect(screen.getByText(
        tr("safetyGuard.overrideExplanation")
      )).toBeInTheDocument();

      expect(screen.getByRole("button", {
        name: tr("safetyGuard.confirmContinue"),
      })).toBeDisabled();
    });

    it("cancels the PIN modal without authorizing an override", () => {
      const { onClose, onSuccess } = openPinModal();

      fireEvent.click(screen.getByRole("button", {
        name: tr("safetyPin.cancel"),
      }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onSuccess).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("localizes PIN lockout duration", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        json: async () => ({
          error: "Too many failed attempts. Please wait 60 seconds before trying again.",
        }),
      });

      const { onSuccess } = openPinModal();
      enterModalPin();

      fireEvent.click(screen.getByRole("button", {
        name: tr("safetyGuard.confirmContinue"),
      }));

      expect(await screen.findByText(
        tr("safetyGuard.lockedSeconds", { seconds: 60 })
      )).toBeInTheDocument();

      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("returns the authorized PIN modal token unchanged", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          overrideToken: "modal-test-token",
        }),
      });

      const { onSuccess } = openPinModal();
      enterModalPin();

      fireEvent.click(screen.getByRole("button", {
        name: tr("safetyGuard.confirmContinue"),
      }));

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith(
          "modal-test-token"
        );
      });

      expect(JSON.parse(fetchMock.mock.calls[0][1].body))
        .toEqual({
          pin: "1234",
          allergen: "shellfish",
          mealRequest: "Test meal",
        });
    });

    it("preserves adaptable allergy conflict choices", () => {
      const onMakeSafe = jest.fn();
      const onMakeOriginal = jest.fn();
      const onCancel = jest.fn();

      render(
        <AllergyConflictModal
          conflict={{
            type: "conflict_adaptable",
            allergens: ["shellfish", "fish"],
            matchedTerms: ["shellfish"],
            dishName: "Test meal",
          }}
          onMakeSafe={onMakeSafe}
          onMakeOriginal={onMakeOriginal}
          onCancel={onCancel}
        />
      );

      expect(screen.getByText(
        tr("allergyConflict.title")
      )).toBeInTheDocument();

      expect(screen.getByRole("dialog")).toHaveTextContent(
        language === "es"
          ? "Mariscos y Pescado"
          : "Shellfish and Fish"
      );

      fireEvent.click(screen.getByText(
        tr("allergyConflict.makeSafe")
      ));
      fireEvent.click(screen.getByText(
        tr("allergyConflict.makeOriginal")
      ));
      fireEvent.click(screen.getByText(
        tr("safetyPin.cancel")
      ));

      expect(onMakeSafe).toHaveBeenCalledTimes(1);
      expect(onMakeOriginal).toHaveBeenCalledTimes(1);
      expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("does not offer adaptation for identity-collapse conflicts", () => {
      const onMakeSafe = jest.fn();
      const onMakeOriginal = jest.fn();

      render(
        <AllergyConflictModal
          conflict={{
            type: "conflict_identity_collapse",
            allergens: ["shellfish"],
            matchedTerms: ["shellfish"],
            dishName: "Shrimp",
          }}
          onMakeSafe={onMakeSafe}
          onMakeOriginal={onMakeOriginal}
          onCancel={jest.fn()}
        />
      );

      expect(screen.queryByText(
        tr("allergyConflict.makeSafe")
      )).not.toBeInTheDocument();

      fireEvent.click(screen.getByText(
        tr("allergyConflict.makeOriginalWithPin")
      ));

      expect(onMakeOriginal).toHaveBeenCalledTimes(1);
      expect(onMakeSafe).not.toHaveBeenCalled();
    });
  }
);
