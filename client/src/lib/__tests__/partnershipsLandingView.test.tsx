/**
 * @jest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import i18n from "@/i18n";
import { PartnershipsLandingView } from "@/components/partnerships/PartnershipsLandingView";
import { OFFICIAL_YOUTUBE_CHANNEL_URL } from "@/lib/tutorialVideoRegistry";

const mockSetLocation = jest.fn();
jest.mock("wouter", () => ({
  useLocation: () => ["/partners", mockSetLocation],
}));

describe("PartnershipsLandingView (Task 1 — EN/ES & Navigation)", () => {
  beforeEach(async () => {
    mockSetLocation.mockClear();
    await i18n.changeLanguage("en");
  });

  afterAll(async () => {
    await i18n.changeLanguage("en");
  });

  test("renders required English content and verifies every public navigation destination", () => {
    render(<PartnershipsLandingView mode="public" />);

    expect(screen.getByText("Your Passion. Your Business.")).toBeTruthy();
    expect(
      screen.getByText("Share what you love. Help others. Build your business with My Perfect Meals."),
    ).toBeTruthy();
    expect(screen.getByText("Affiliate & Creator Program")).toBeTruthy();
    expect(
      screen.getByText("Earn 30% recurring commissions for 24 months on qualifying subscriptions."),
    ).toBeTruthy();
    expect(screen.getByText("No ProCare or Organization purchase required.")).toBeTruthy();
    expect(screen.getByText("Business & Professional")).toBeTruthy();
    expect(screen.getByText("Starting at $44.99/month.")).toBeTruthy();
    expect(screen.getByText("Founding Business Partners")).toBeTruthy();
    expect(screen.getByText("Learn it. Share it. Earn with it.")).toBeTruthy();

    // Verify Video Tutorials link points to official YouTube channel
    const videoLink = screen.getByRole("link", { name: /Watch Video Tutorials/i });
    expect(videoLink.getAttribute("href")).toBe(OFFICIAL_YOUTUBE_CHANNEL_URL);
    expect(videoLink.getAttribute("href")).toBe(
      "https://www.youtube.com/channel/UCrWDH5CTpYtsOMI4jI2OUjg",
    );

    // Public mode must NOT expose Admin Partner Management
    expect(screen.queryByText("Partner Management")).toBeNull();

    // Verify all public button routes
    const expectations: Array<[string, string]> = [
      ["Become an Affiliate", "/auth?mode=signup&redirect=%2Fbusiness-center%2Faffiliate"],
      ["Start Your Business", "/business/start"],
      ["Explore Partnership", "/partners/founding"],
      ["Healthcare & Clinical Partnerships", "/partners/healthcare"],
      ["Industry & Strategic Partnerships", "/partners/industry"],
      ["White Label Solutions", "/partners/white-label"],
      ["Open Academy", "/academy"],
      ["Already a member? Sign in", "/auth?mode=login"],
    ];

    for (const [label, expectedRoute] of expectations) {
      mockSetLocation.mockClear();
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      fireEvent.click(screen.getByRole("button", { name: new RegExp(escaped, "i") }));
      expect(mockSetLocation).toHaveBeenCalledWith(expectedRoute);
    }
  });

  test("verifies authenticated routes and admin-only Partner Management visibility", () => {
    render(<PartnershipsLandingView mode="authenticated" isAdmin={true} />);

    const expectations: Array<[string, string]> = [
      ["Become an Affiliate", "/business-center/affiliate"],
      ["Start Your Business", "/business/start"],
      ["Explore Partnership", "/business-center/founding-partner"],
      ["Healthcare & Clinical Partnerships", "/business-center/healthcare"],
      ["Industry & Strategic Partnerships", "/business-center/industry"],
      ["White Label Solutions", "/business-center/white-label"],
      ["How Partnerships Work", "/business-center/how-partnerships-work"],
      ["Partner Management", "/business-center/partners/manage"],
      ["Open Academy", "/business-center/academy"],
    ];

    for (const [label, expectedRoute] of expectations) {
      mockSetLocation.mockClear();
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      fireEvent.click(screen.getByRole("button", { name: new RegExp(escaped, "i") }));
      expect(mockSetLocation).toHaveBeenCalledWith(expectedRoute);
    }

    // Authenticated mode does not show public sign-in footer link
    expect(screen.queryByText("Already a member? Sign in")).toBeNull();
  });

  test("renders complete Spanish localization while preserving My Perfect Meals and ProCare brand names", async () => {
    await i18n.changeLanguage("es");
    render(<PartnershipsLandingView mode="public" />);

    expect(screen.getByText("Tu pasión. Tu negocio.")).toBeTruthy();
    expect(
      screen.getByText("Comparte lo que amas. Ayuda a otros. Construye tu negocio con My Perfect Meals."),
    ).toBeTruthy();
    expect(screen.getByText("Programa de Afiliados y Creadores")).toBeTruthy();
    expect(screen.getByText("No se requiere comprar ProCare ni una Organización.")).toBeTruthy();
    expect(screen.getByText("Negocios y Profesionales")).toBeTruthy();
    expect(screen.getByText("Socios Comerciales Fundadores")).toBeTruthy();
    expect(screen.getByText("Apréndelo. Compártelo. Gana con ello.")).toBeTruthy();
    expect(screen.getByText("My Perfect Meals Academy")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ver Tutoriales en Video/i }).getAttribute("href")).toBe(
      "https://www.youtube.com/channel/UCrWDH5CTpYtsOMI4jI2OUjg",
    );
  });
});
