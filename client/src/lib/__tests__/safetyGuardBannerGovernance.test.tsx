/**
 * @jest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { SafetyGuardBanner, type SafetyAlertState } from "@/components/SafetyGuardBanner";

const advisory: SafetyAlertState = {
  show: true,
  result: "ADVISORY",
  blockedTerms: ["steak"],
  blockedCategories: ["dietary identity"],
  ambiguousTerms: [],
  message: "Your Nutrition Life Plan is currently set to vegan.",
  suggestion: "Chef can create a vegan-friendly alternative.",
  reasonCode: "dietary_identity:vegan",
  enforcementLevel: "advisory",
  overrideAllowed: true,
  requestedFood: "steak",
  recommendedAlternative: "Create a vegan-friendly version.",
};

describe("SafetyGuardBanner food governance choices", () => {

  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage("en");
  });

  it("localizes advisory choices in Spanish and preserves callbacks", async () => {
    await i18n.changeLanguage("es");

    const onAcceptAlternative = jest.fn();
    const onContinueAnyway = jest.fn();

    render(
      <SafetyGuardBanner
        alert={advisory}
        mealRequest="Steak"
        onDismiss={jest.fn()}
        onOverrideSuccess={jest.fn()}
        onAcceptAlternative={onAcceptAlternative}
        onContinueAnyway={onContinueAnyway}
      />,
    );

    fireEvent.click(screen.getByRole("button", {
      name: "Seguir mi plan de alimentación Vegana",
    }));

    fireEvent.click(screen.getByRole("button", {
      name: "Continuar con steak",
    }));

    expect(onAcceptAlternative).toHaveBeenCalledTimes(1);
    expect(onContinueAnyway).toHaveBeenCalledTimes(1);
  });

  it("preserves hard-block restrictions in Spanish", async () => {
    await i18n.changeLanguage("es");

    render(
      <SafetyGuardBanner
        alert={{
          ...advisory,
          result: "BLOCKED",
          enforcementLevel: "hard_block",
          overrideAllowed: false,
          reasonCode: "allergy:beef",
        }}
        mealRequest="Steak"
        onDismiss={jest.fn()}
        onOverrideSuccess={jest.fn()}
        onAcceptAlternative={jest.fn()}
        onContinueAnyway={jest.fn()}
      />,
    );

    expect(screen.getByRole("heading")).toHaveTextContent(
      "Protección contra alergias activa"
    );

    expect(screen.queryByRole("button", {
      name: "Continuar con steak",
    })).not.toBeInTheDocument();

    expect(screen.queryByRole("button", {
      name: "Seguir mi plan de alimentación Vegana",
    })).not.toBeInTheDocument();
  });

  it("offers both the recommended alternative and a conscious advisory override", () => {
    const onAcceptAlternative = jest.fn();
    const onContinueAnyway = jest.fn();
    render(
      <SafetyGuardBanner
        alert={advisory}
        mealRequest="Steak"
        onDismiss={jest.fn()}
        onOverrideSuccess={jest.fn()}
        onAcceptAlternative={onAcceptAlternative}
        onContinueAnyway={onContinueAnyway}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Follow My Vegan Plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue With steak" }));

    expect(onAcceptAlternative).toHaveBeenCalledTimes(1);
    expect(onContinueAnyway).toHaveBeenCalledTimes(1);
  });

  it("never exposes an advisory continue action for a server hard block", () => {
    render(
      <SafetyGuardBanner
        alert={{
          ...advisory,
          result: "BLOCKED",
          enforcementLevel: "hard_block",
          overrideAllowed: false,
          reasonCode: "allergy:beef",
        }}
        mealRequest="Steak"
        onDismiss={jest.fn()}
        onOverrideSuccess={jest.fn()}
        onAcceptAlternative={jest.fn()}
        onContinueAnyway={jest.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Continue With steak" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Follow My Vegan Plan" })).not.toBeInTheDocument();
  });

  it("always offers a profile-aligned choice even when the surface has no custom handler", () => {
    const onDismiss = jest.fn();
    render(
      <SafetyGuardBanner
        alert={advisory}
        mealRequest="Steak"
        onDismiss={onDismiss}
        onOverrideSuccess={jest.fn()}
        onContinueAnyway={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Follow My Vegan Plan" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});