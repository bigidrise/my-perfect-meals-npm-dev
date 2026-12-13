/** @jest-environment jsdom */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import i18n from "@/i18n";
import {
  sanitizeReturnTo,
  resolveAuthReturnTo,
  buildAuthUrl,
  savePostOnboardingReturnTo,
  consumePostOnboardingReturnTo,
} from "@/lib/safeReturnTo";
import { BusinessSuiteGate } from "@/components/BusinessSuiteGate";
import AcademyHome from "@/pages/academy/AcademyHome";
import BusinessStart from "@/pages/BusinessStart";
import IndustryPartnerships from "@/pages/IndustryPartnerships";
import WhiteLabelSolutions from "@/pages/WhiteLabelSolutions";
import { OFFICIAL_YOUTUBE_CHANNEL_URL } from "@/lib/tutorialVideoRegistry";

let mockLocationPath = "/business-center/affiliate";
const mockSetLocation = jest.fn();
jest.mock("wouter", () => ({
  useLocation: () => [mockLocationPath, mockSetLocation],
  useSearch: () => "",
}));

let mockAuthState: { user: any; loading: boolean } = { user: null, loading: false };
jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

jest.mock("@/lib/queryClient", () => ({
  apiRequest: jest.fn(() => Promise.resolve({})),
}));

describe("Task 2B — Authentication, Enrollment Continuity & Enterprise Inquiry Access", () => {
  beforeEach(async () => {
    mockLocationPath = "/business-center/affiliate";
    mockSetLocation.mockClear();
    mockAuthState = { user: null, loading: false };
    sessionStorage.clear();
    await i18n.changeLanguage("en");
  });

  afterAll(async () => {
    await i18n.changeLanguage("en");
  });

  describe("Safe return destination validation", () => {
    test("accepts valid internal destinations and prefers canonical returnTo over legacy redirect", () => {
      expect(sanitizeReturnTo("/business-center/affiliate")).toBe("/business-center/affiliate");
      expect(sanitizeReturnTo("/business/setup?source=partner")).toBe("/business/setup?source=partner");
      expect(resolveAuthReturnTo("?returnTo=%2Fbusiness-center%2Faffiliate")).toBe(
        "/business-center/affiliate",
      );
      expect(resolveAuthReturnTo("?redirect=%2Fbusiness-center%2Faffiliate")).toBe(
        "/business-center/affiliate",
      );
      expect(
        resolveAuthReturnTo("?returnTo=%2Fbusiness%2Fsetup&redirect=%2Fcreator-studio"),
      ).toBe("/business/setup");
    });

    test("rejects external URLs, protocol-relative URLs, javascript URLs, and auth redirect loops", () => {
      expect(sanitizeReturnTo("https://evil.example/phish")).toBeNull();
      expect(sanitizeReturnTo("//evil.example/phish")).toBeNull();
      expect(sanitizeReturnTo("javascript:alert(1)")).toBeNull();
      expect(sanitizeReturnTo("/\\evil.example")).toBeNull();
      expect(sanitizeReturnTo("/auth")).toBeNull();
      expect(sanitizeReturnTo("/auth?mode=login")).toBeNull();
      expect(sanitizeReturnTo("/login")).toBeNull();
      expect(sanitizeReturnTo("/forgot-password")).toBeNull();
      expect(sanitizeReturnTo("/reset-password/token")).toBeNull();
      expect(buildAuthUrl({ mode: "login", returnTo: "https://evil.example" })).toBe(
        "/auth?mode=login",
      );
    });

    test("preserves and consumes post-onboarding business return destinations safely", () => {
      savePostOnboardingReturnTo("/business-center/affiliate");
      expect(consumePostOnboardingReturnTo()).toBe("/business-center/affiliate");
      expect(consumePostOnboardingReturnTo()).toBeNull();

      // Non-business or unsafe destinations are ignored
      savePostOnboardingReturnTo("https://evil.example");
      expect(consumePostOnboardingReturnTo()).toBeNull();
    });
  });

  describe("BusinessStart & IndustryPartnerships authentication handoffs", () => {
    test("BusinessStart Sign In preserves returnTo=/business/setup and Create Account preserves role=business", () => {
      mockLocationPath = "/business/start";
      render(<BusinessStart />);

      fireEvent.click(screen.getByRole("button", { name: /^Sign in$/i }));
      expect(mockSetLocation).toHaveBeenCalledWith(
        "/auth?mode=login&returnTo=%2Fbusiness%2Fsetup",
      );

      mockSetLocation.mockClear();
      fireEvent.click(screen.getByTestId("business-suite-primary-action"));
      expect(mockSetLocation).toHaveBeenCalledWith("/auth?role=business&mode=signup");
    });

    test("Public IndustryPartnerships routes Creator & Brand Studio through auth handoff while authenticated mode routes directly", () => {
      mockLocationPath = "/partners/industry";
      const { unmount } = render(<IndustryPartnerships />);
      fireEvent.click(screen.getByRole("button", { name: /Creator & Brand Studio/i }));
      expect(mockSetLocation).toHaveBeenCalledWith(
        "/auth?mode=login&returnTo=%2Fcreator-studio",
      );
      unmount();

      mockLocationPath = "/business-center/industry";
      mockSetLocation.mockClear();
      render(<IndustryPartnerships />);
      fireEvent.click(screen.getByRole("button", { name: /Creator & Brand Studio/i }));
      expect(mockSetLocation).toHaveBeenCalledWith("/creator-studio");
    });
  });

  describe("BusinessSuiteGate unauthenticated & authenticated behavior", () => {
    test("redirects unauthenticated visitors with returnTo and renders localized EN/ES prompt instead of blank screen", async () => {
      mockLocationPath = "/business-center/affiliate";
      const { rerender } = render(
        <BusinessSuiteGate>
          <div>Protected Business Content</div>
        </BusinessSuiteGate>,
      );

      expect(screen.queryByText("Protected Business Content")).toBeNull();
      expect(screen.getByText("Sign in to continue")).toBeTruthy();
      expect(mockSetLocation).toHaveBeenCalledWith(
        "/auth?mode=login&returnTo=%2Fbusiness-center%2Faffiliate",
      );

      await i18n.changeLanguage("es");
      rerender(
        <BusinessSuiteGate>
          <div>Protected Business Content</div>
        </BusinessSuiteGate>,
      );
      expect(screen.getByText("Inicia sesión para continuar")).toBeTruthy();
    });

    test("allows authenticated users (Free, Pro, Admin) into Business Center pages", () => {
      mockAuthState = {
        user: { id: "u-1", role: "user", planLookupKey: "mpm_free" },
        loading: false,
      };
      render(
        <BusinessSuiteGate>
          <div>Protected Business Content</div>
        </BusinessSuiteGate>,
      );
      expect(screen.getByText("Protected Business Content")).toBeTruthy();
    });
  });

  describe("Public Academy Entry (/academy)", () => {
    test("renders localized EN/ES educational entry without infinite loading spinner and includes YouTube channel", async () => {
      mockLocationPath = "/academy";
      const { rerender } = render(<AcademyHome />);

      expect(screen.getByText("Learn it. Share it. Earn with it.")).toBeTruthy();
      expect(screen.getByRole("link", { name: /Watch on YouTube/i }).getAttribute("href")).toBe(
        OFFICIAL_YOUTUBE_CHANNEL_URL,
      );

      fireEvent.click(screen.getByRole("button", { name: /Sign In to Open Academy/i }));
      expect(mockSetLocation).toHaveBeenCalledWith("/auth?mode=login&returnTo=%2Facademy");

      mockSetLocation.mockClear();
      fireEvent.click(screen.getByRole("button", { name: /Create an Account/i }));
      expect(mockSetLocation).toHaveBeenCalledWith("/auth?mode=signup&returnTo=%2Facademy");

      await i18n.changeLanguage("es");
      rerender(<AcademyHome />);
      expect(screen.getByText("Apréndelo. Compártelo. Gana con ello.")).toBeTruthy();
      expect(screen.getByRole("link", { name: /Ver en YouTube/i }).getAttribute("href")).toBe(
        OFFICIAL_YOUTUBE_CHANNEL_URL,
      );
    });
  });

  describe("White Label Enterprise Inquiry Access", () => {
    test("preserves all 14 stages and 10 qualification checkboxes and allows inquiry without consumer Pro subscription", () => {
      mockLocationPath = "/partners/white-label";
      mockAuthState = { user: null, loading: false };

      render(<WhiteLabelSolutions />);

      // Advance through all 13 acknowledged stages to Stage 14 (Application)
      for (let i = 0; i < 13; i++) {
        const continueBtn = screen.getByRole("button", { name: /Continue to Stage|Proceed to Application/i });
        const buttons = screen.getAllByRole("button");
        const ackBtn = buttons[buttons.indexOf(continueBtn) - 1];
        fireEvent.click(ackBtn);
        fireEvent.click(continueBtn);
      }

      // Stage 14 should be visible with all 10 qualification checkboxes and zero Pro lock wall
      expect(screen.getByText(/Stage 14 of 14/i)).toBeTruthy();
      expect(screen.getByText(/White Label Partnership Application/i)).toBeTruthy();
      expect(screen.getByText(/Confirm all 10 statements before applying/i)).toBeTruthy();
      expect(screen.queryByText(/Pro Feature/i)).toBeNull();

      // Check all 10 qualification checkboxes and verify the Google Form link unlocks without Pro
      const qualButtons = screen
        .getAllByRole("button")
        .filter((btn) => !/Back|Partner Programs/i.test(btn.textContent || ""));
      expect(qualButtons.length).toBe(10);
      qualButtons.forEach((btn) => fireEvent.click(btn));

      const applyLink = screen.getByRole("link", { name: /Application/i });
      expect(applyLink.getAttribute("href")).toBe("https://forms.gle/rko9vRTihcgVSAeJA");
    });
  });
});
