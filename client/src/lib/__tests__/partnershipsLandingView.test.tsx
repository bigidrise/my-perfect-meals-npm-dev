/**
 * @jest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import i18n from "@/i18n";
import { PartnershipsLandingView } from "@/components/partnerships/PartnershipsLandingView";
import { OFFICIAL_YOUTUBE_CHANNEL_URL } from "@/lib/tutorialVideoRegistry";
import { suppressReleaseBanner } from "@/components/ReleaseBannerMount";
import IndustryPartnerships from "@/pages/IndustryPartnerships";

jest.mock("@/contexts/UpdateContext", () => ({
  useUpdateState: () => ({ hasUpdate: false, releaseNotes: [], releaseId: null }),
}));

let mockLocationPath = "/partners";
const mockSetLocation = jest.fn();
jest.mock("wouter", () => ({
  useLocation: () => [mockLocationPath, mockSetLocation],
}));

describe("PartnershipsLandingView & Task 2A Public Navigation", () => {
  beforeEach(async () => {
    mockLocationPath = "/partners";
    mockSetLocation.mockClear();
    await i18n.changeLanguage("en");
  });

  afterAll(async () => {
    await i18n.changeLanguage("en");
  });

  test("renders required English content, non-repetitive pricing/commission, and verifies every public navigation destination", () => {
    render(<PartnershipsLandingView mode="public" />);

    expect(screen.getByText("Your Passion. Your Business.")).toBeTruthy();
    expect(
      screen.getByText("Share what you love. Help others. Build your business with My Perfect Meals."),
    ).toBeTruthy();
    expect(screen.getByText("Affiliate & Creator Program")).toBeTruthy();
    expect(
      screen.getByText(
        "Earn 30% recurring commissions for the first 24 months of qualifying customer subscriptions.",
      ),
    ).toBeTruthy();
    expect(screen.getAllByText(/30%/).length).toBe(1);
    expect(
      screen.getByText("Independent affiliates do not need ProCare or an Organization subscription."),
    ).toBeTruthy();
    expect(screen.getByText("Business & Professional")).toBeTruthy();
    expect(screen.getAllByText(/\$44\.99\/month/i).length).toBe(1);
    expect(screen.getByText("Founding Business Partners")).toBeTruthy();
    expect(screen.getByText("By Application")).toBeTruthy();
    expect(screen.queryByText("Approved Partnership")).toBeNull();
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
      ["Become an Affiliate", "/auth?mode=signup&returnTo=%2Fbusiness-center%2Faffiliate"],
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
    expect(
      screen.getByText(
        "Los afiliados independientes no necesitan ProCare ni una suscripción de Organización.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Negocios y Profesionales")).toBeTruthy();
    expect(screen.getAllByText(/\$44\.99\/mes/i).length).toBe(1);
    expect(screen.getByText("Socios Comerciales Fundadores")).toBeTruthy();
    expect(screen.getByText("Por solicitud")).toBeTruthy();
    expect(screen.getByText("Apréndelo. Compártelo. Gana con ello.")).toBeTruthy();
    expect(screen.getByText("My Perfect Meals Academy")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ver Tutoriales en Video/i }).getAttribute("href")).toBe(
      "https://www.youtube.com/channel/UCrWDH5CTpYtsOMI4jI2OUjg",
    );
  });

  test("suppresses release banner on /partners and public subroutes without affecting authenticated app routes", () => {
    expect(suppressReleaseBanner("/partners")).toBe(true);
    expect(suppressReleaseBanner("/partners/industry")).toBe(true);
    expect(suppressReleaseBanner("/partners/founding")).toBe(true);
    expect(suppressReleaseBanner("/dashboard")).toBe(false);
    expect(suppressReleaseBanner("/business-center/partners")).toBe(false);
  });

  test("IndustryPartnerships routes public visitors to /partners/* destinations and authenticated users to /business-center/*", () => {
    mockLocationPath = "/partners/industry";
    const { unmount } = render(<IndustryPartnerships />);

    fireEvent.click(screen.getAllByRole("button", { name: /Founding Business Partner/i })[0]);
    expect(mockSetLocation).toHaveBeenCalledWith("/partners/founding");

    mockSetLocation.mockClear();
    fireEvent.click(screen.getAllByRole("button", { name: /White Label Opportunities/i })[0]);
    expect(mockSetLocation).toHaveBeenCalledWith("/partners/white-label");
    unmount();

    mockLocationPath = "/business-center/industry";
    mockSetLocation.mockClear();
    render(<IndustryPartnerships />);

    fireEvent.click(screen.getAllByRole("button", { name: /Founding Business Partner/i })[0]);
    expect(mockSetLocation).toHaveBeenCalledWith("/business-center/founding-partner");

    mockSetLocation.mockClear();
    fireEvent.click(screen.getAllByRole("button", { name: /White Label Opportunities/i })[0]);
    expect(mockSetLocation).toHaveBeenCalledWith("/business-center/white-label");
  });
});
